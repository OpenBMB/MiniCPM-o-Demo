import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { chromium } from "playwright";
const shell =
  homedir() +
  "/Library/Caches/ms-playwright/chromium_headless_shell-1194/chrome-mac/headless_shell";
const browser = await chromium.launch({
  executablePath: existsSync(shell) ? shell : undefined,
  args: [
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
  ],
});
try {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
  p.setDefaultTimeout(5000);
  const events = [],
    results = [],
    errors = [];
  let send, frameId;
  p.on("pageerror", (e) => errors.push(e.message));
  await p.routeWebSocket(/\/v1\/realtime/, (ws) => {
    send = (data) => ws.send(JSON.stringify(data));
    ws.onMessage((raw) => {
      const m = JSON.parse(raw);
      if (m.type === "session.init") {
        assert.deepEqual(
          m.payload.system.tools.map((t) => t.function.name),
          ["fire"],
        );
        send({ type: "session.created", session_id: "fake" });
      }
      if (m.type === "input.standalone_event") events.push(m.event_id);
      if (m.type === "input.tool_result") results.push(m.content);
      if (m.type === "input.append" && m.input.video_frames?.length)
        frameId = m.input.input_id;
      if (m.type === "session.close") ws.close();
    });
    send({ type: "session.queue_done" });
  });
  const url = process.env.O5_URL || "http://127.0.0.1:18805/";
  await p.goto(url + "?flight=auto#flight");
  await p.locator(".start").click();
  await p.locator(".af-preview img").waitFor();
  assert.ok(frameId);
  send({ type: "response.unit.started", unit_index: 1, input_id: frameId });
  const first = frameId;
  send({
    type: "response.tool_call.begin",
    unit_index: 1,
    tool_call_id: "one",
  });
  await p.waitForTimeout(1250);
  assert.notEqual(frameId, first);
  send({ type: "response.unit.started", unit_index: 2, input_id: frameId });
  const tool = (id, lane) =>
    send({
      type: "response.tool_call.done",
      unit_index: 2,
      tool_call_id: id,
      call: { name: "fire", arguments: { lane } },
    });
  tool("one", "左");
  tool("one", "左");
  tool("two", "前");
  await p.locator(".af-log button").nth(1).click();
  await p.getByText("回到最新画面").waitFor();
  assert.equal(await p.locator(".af-preview img").count(), 1);
  assert.equal(await p.locator(".af-log button").count(), 2);
  assert.equal(results.length, 2);
  assert.match(results[0], /^(命中|击落|落空)$/);
  assert.equal(results[1], "无效");
  const startImage = await p.locator(".af-preview img").getAttribute("src");
  await p.getByText("看完成帧").click();
  assert.notEqual(
    await p.locator(".af-preview img").getAttribute("src"),
    startImage,
  );
  await p.getByText("看开始帧").click();
  assert.equal(
    await p.locator(".af-preview img").getAttribute("src"),
    startImage,
  );
  await p.waitForTimeout(1300);
  assert.deepEqual(events, ["flight_start"]);
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  if (process.env.FLIGHT_SCREEN)
    await p.screenshot({ path: process.env.FLIGHT_SCREEN });
  await p.locator(".end").click();
  await p.locator(".start").waitFor();
  assert.deepEqual(errors, []);
  await p.goto(url + "#flight");
  await p.reload();
  await p.getByRole("button", { name: "开始飞行" }).waitFor();
  await p.getByRole("button", { name: "Prompt / Tools" }).click();
  const config = JSON.parse(await p.locator("pre").innerText());
  assert.equal(config.version, "flight-2.4");
  assert.deepEqual(config.system.tools.map((t) => t.function.name), ["fire"]);
  await p.goto(url + "cases/flight/auto/preview.html?route=straight");
  await p.locator("canvas").waitFor();
  const pixels = await p.evaluate(async () => {
    const { draw } = await import("/cases/flight/auto/art.ts");
    const { Battle } = await import("/cases/flight/auto/battle.ts");
    const canvas = document.createElement("canvas");
    canvas.width = 540;
    canvas.height = 640;
    const c = canvas.getContext("2d", { willReadFrequently: true });
    const battle = new Battle(4500, () => 0.99);
    function redPixels(ms, y, height) {
      battle.advance(ms);
      draw(c, battle, ms);
      const data = c.getImageData(360, y, 180, height).data;
      let count = 0;
      for (let i = 0; i < data.length; i += 4)
        if (data[i] > 145 && data[i + 1] < 80) count++;
      return count;
    }
    const samples = [
      redPixels(0, 0, 640),
      redPixels(200, 0, 24),
      redPixels(200, 24, 616),
      redPixels(4700, 495, 145),
      redPixels(4700, 0, 24),
      redPixels(5100, 495, 145),
    ];
    battle.fire("右", 6500);
    battle.fire("左", 6510);
    samples.push(redPixels(6600, 160, 80), redPixels(7000, 160, 80));
    return samples.map((n) => n > 0);
  });
  assert.deepEqual(pixels, [
    false,
    true,
    false,
    true,
    true,
    false,
    true,
    false,
  ]);
  // A complete manual game does not require a session or microphone.
  await p.getByText("重新开始").click();
  await p.waitForTimeout(500);
  for (const key of ["1", "2", "3"]) {
    await p.keyboard.press(key);
    await p.keyboard.press(key);
  }
  await p
    .locator("#kills")
    .filter({ hasText: /^[1-9]/ })
    .waitFor();
  assert.deepEqual(events, ["flight_start"]);
  assert.deepEqual(errors, []);
  console.log(
    "flight auto UI, frame match, duplicate, single start, default autonomous entry, canvas and manual controls OK",
  );
} finally {
  await browser.close();
}
