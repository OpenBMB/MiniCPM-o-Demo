// Requires the local playground + Gallery services and the packaged scene presets.
// The model connection is mocked; no inference or tool execution is performed.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const origin = process.env.GALLERY_PRESET_TEST_ORIGIN || 'http://127.0.0.1:5186';
const root = fileURLToPath(new URL('../../', import.meta.url)).replace(/\/$/, '');
const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/gallery-preset-alignment.json', import.meta.url)),
);
const sha = (value) => createHash('sha256').update(value).digest('hex');
const canonical = (value) =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, canonical(value[key])]),
        )
      : value;
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const wire = [];
  await page.routeWebSocket(/\/v1\/realtime/, (ws) => {
    let closed = false;
    ws.onMessage((data) => {
      const frame = JSON.parse(String(data));
      if (frame.type === 'session.close') {
        closed = true;
        ws.close();
        return;
      }
      if (frame.type !== 'session.init') return;
      wire.push(frame.payload);
      ws.send(JSON.stringify({ type: 'session.created', session_id: 'preset-alignment-test' }));
    });
    setTimeout(() => {
      if (!closed) ws.send(JSON.stringify({ type: 'session.queue_done' }));
    }, 30);
  });
  await page.goto(origin);
  const exercised = await page.evaluate(
    async ({ root, rows }) => {
      const { galleryCases } = await import('/app/registry.ts');
      const { SessionController } = await import('/shared/session/controller.ts');
      const { defaultsFor } = await import('/shared/session/options.ts');
      const { FcRealtimeClient } = await import(`/@fs${root}/shared/core/realtime-client.js`);
      const exercised = [];
      for (const definition of galleryCases) {
        const controller = new SessionController(definition);
        const factory = await definition.loadScene();
        // Create the production scene without rendering or opening a SubAgent workspace.
        controller.scene = factory.create({
          stageEl: document.createElement('div'),
          demoId: definition.id,
          getClient: () => null,
          readOnly: true,
          api: {
            url: () => {
              throw new Error('Unexpected tool execution');
            },
          },
          shell: {},
        });
        let settings = { ...defaultsFor(definition.id), gallery: '', voice: '', fcVideo: false };
        const patch = await controller.loadPreset(settings);
        const expected = rows.filter((row) => row.scene === definition.id);
        if (patch.preset !== expected[0].preset)
          throw new Error(`Unexpected default preset: ${definition.id}/${patch.preset}`);
        const options = controller.presets.map((p) => p.id);
        if (JSON.stringify(options) !== JSON.stringify(expected.map((p) => p.preset)))
          throw new Error(`Preset options differ: ${definition.id}/${options}`);
        const aliases =
          definition.id === 'standalone' ? ['zh_nothink', 'en_nothink'] : [];
        for (const preset of [...options, ...aliases]) {
          settings = { ...settings, ...(await controller.loadPreset(settings, preset)) };
          const payload = await controller.fcPayload(settings);
          const client = new FcRealtimeClient();
          const accepted = new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('Mock session timeout')), 5000);
            client.onEvent = (event) => {
              if (event.type === 'session.created') {
                clearTimeout(timer);
                resolve();
              }
            };
          });
          await client.connect(
            `${location.origin.replace(/^http/, 'ws')}/e/test/v1/realtime?model=MiniCPM-o-5.5&mode=audio`,
          );
          client.initSession(payload);
          await accepted;
          client.disconnect();
          exercised.push({ scene: definition.id, preset });
        }
        if (definition.id === 'board') {
          const { buildBoardQuickSettings } = await import(
            `/@fs${root}/board/web/quick-settings.js`
          );
          const setting = buildBoardQuickSettings(controller.defaults.default_system).get(options[0]);
          if (
            setting.segments.length !== 2 ||
            setting.segments.some((segment) => segment.kind !== 'text')
          )
            throw new Error('Board preset must contain prefix and task text only');
        }
        controller.unmountScene();
      }
      return exercised;
    },
    { root, rows: fixture.presets },
  );

  assert.equal(wire.length, exercised.length);
  for (const [index, { scene, preset }] of exercised.entries()) {
    const alias =
      {
        zh_nothink: 'zh_think',
        en_nothink: 'en_general',
      }[preset] || preset;
    const expected = fixture.presets.find((row) => row.scene === scene && row.preset === alias);
    assert.ok(expected, `${scene}/${preset} has no preset source`);
    const payload = wire[index];
    const segments = payload.system.segments;
    const label = `${scene}/${preset}`;
    assert.deepEqual(
      segments.map((s) => s.kind),
      ['text', 'text'],
      label,
    );
    assert.equal(sha(segments[0].text), expected.prefix_sha256, `${label} prefix`);
    assert.equal(sha(segments[1].text), expected.task_sha256, `${label} task`);
    assert.equal(
      sha(JSON.stringify(canonical(payload.system.tools))),
      expected.tools_sha256,
      `${label} tools`,
    );
    for (const field of ['protocol_version', 'client_settings', 'config'])
      assert.equal(field in payload, false, `${label} ${field}`);
  }
  assert.deepEqual(errors, []);
  console.log(
    `Preset alignment: ${fixture.presets.length} presets and ${exercised.length - fixture.presets.length} legacy IDs passed; actual session.init prefix, task and complete tools match.`,
  );
} finally {
  await browser.close();
}
