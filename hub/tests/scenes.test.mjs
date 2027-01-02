import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { createServer } from 'vite';
import { compactSearch, compactTavily, execute } from '../server/tools.mjs';

const vite = await createServer({
  configFile: false,
  envFile: false,
  server: { middlewareMode: true, ws: false, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});
after(() => vite.close());
const load = (name) => vite.ssrLoadModule('/src/scenes/' + name + '.ts');
const { dailyRunner, dailySpec, mapLookup } = await load('daily/tools');
const { init } = await load('realtime');
const { renderTask } = await load('daily/prompt');
const { sceneIds, sceneDefinition } = await load('catalog');
const { Orchard } = await load('play-fruit/game');
const { addTime, readAnswerPoint } = await load('answer/tools');
const { parse } = await load('story/tools');
test('Photo Coach uses zh voice in both directions while prefixes follow the call language', () => {
  for (const scene of ['daily', 'answer', 'story', 'play-fruit', 'reading']) {
    for (const language of ['zh', 'en']) {
      for (const video of scene === 'daily' ? [false, true] : [true]) {
        const input = sceneDefinition(scene)?.input;
        const { payload } = init({ scene, language, input }, video, 'prompt', []);
        const voice = scene === 'reading' ? 'zh' : language;
        assert.equal(payload.voice, voice);
        assert.equal(payload.protocol_version, '5');
        assert.equal(payload.fc_duplex, true);
        assert.equal(payload.max_slice_nums, video ? 2 : undefined);
        const budgets = scene === 'daily' || scene === 'answer';
        assert.equal(payload.config.non_spoken_budget_while_listening, budgets ? 45 : undefined);
        assert.equal(payload.config.non_spoken_budget_while_speaking, budgets ? 25 : undefined);
        const prefix = payload.system.segments[0].text;
        assert.match(prefix, language === 'zh' ? /^你处于/ : /^You are/);
        assert.equal(prefix.includes('user_video_slot'), video && scene !== 'answer');
        assert.equal(
          /你可以在 ai_non_spoken_slot 中生成 think|You may generate think/.test(prefix),
          scene === 'answer',
        );
        assert.deepEqual(
          payload.system.segments.map((s) => s.kind),
          ['text', 'text'],
        );
        assert.match(prefix, /使用以下音频中的声音说话。\n$|voice in the following audio\.\n$/);
        assert.equal(payload.config.runtime, 'fc_duplex');
        assert.equal(payload.config.sample_rate, 16000);
        const reference = { wav: 'wav', pcm: 'pcm' };
        const voiced = init({ scene, language }, video, 'prompt', [], { reference }).payload;
        const audio = { source: 'base64', format: 'wav', data: 'wav' };
        assert.deepEqual(
          voiced.system.segments.map((s) => s.kind),
          ['text', 'audio', 'text'],
        );
        assert.deepEqual(voiced.system.segments[1].audio, audio);
        assert.deepEqual(voiced.tts_prompt_audio, audio);
        assert.equal(voiced.voice, voice);
        assert.equal(
          init({ scene, language }, video, 'prompt', [], { prefix: 'custom' }).payload.voice,
          voice,
        );
      }
    }
  }
});
test('Every scene registers itself with bilingual copy, prompts and valid tools', () => {
  assert.deepEqual(sceneIds.slice(0, 5), ['reading', 'story', 'daily', 'play-fruit', 'answer']);
  const titles = { zh: new Set(), en: new Set() };
  for (const id of sceneIds.filter((id) => id !== 'daily')) {
    const definition = sceneDefinition(id);
    for (const language of ['zh', 'en']) {
      for (const copy of [definition.copy, definition.englishCallCopy].filter(Boolean)) {
        const text = copy[language];
        for (const key of ['title', 'description', 'intro', 'help']) assert(text[key]?.trim(), id + ' ' + key);
        assert.equal(text.steps.length, 3, id);
        assert(text.steps.every((step) => step.title.trim() && step.text.trim()), id);
      }
      const { title } = definition.copy[language];
      assert(!titles[language].has(title), 'Duplicate title: ' + title);
      titles[language].add(title);
      const { module } = definition;
      if (module) assert(module.english, id + ' needs an English prompt');
      const spec = module
        ? language === 'en'
          ? module.english
          : module
        : { prompt: definition.instructions(language), tools: definition.tools(language) };
      assert(spec.prompt.trim(), id);
      const names = spec.tools.map((tool) => tool.function.name);
      assert.equal(new Set(names).size, names.length, id);
      if (!module) assert(names.every((name) => ['point_at', 'add_time'].includes(name)), id);
    }
  }
});
test('Daily tools follow provider availability, with no credentials in the prompt', () => {
  const names = (config, on = true) => dailySpec(config, 'zh', on).tools.map((t) => t.function.name);
  assert.deepEqual(names({}), ['show_card']);
  assert.deepEqual(names({ maps: true, weather: true, iqs: true, tavily: true }, false), []);
  assert.deepEqual(names({ iqs: true, tavily: true }), ['show_card', 'web_search']);
  assert.deepEqual(names({ tavily: true }), ['show_card']);
  const english = (config) => dailySpec(config, 'en', true).tools.map((t) => t.function.name);
  assert.deepEqual(english({ iqs: true }), ['show_card']);
  assert.deepEqual(english({ iqs: true, tavily: true }), ['show_card', 'tavily_search']);
  assert.deepEqual(english({ tavily: true }), ['show_card', 'tavily_search']);
  assert.deepEqual(names({ maps: true }), ['get_client_location', 'map_search', 'show_card']);
  assert.deepEqual(names({ weather: true }), ['get_weather', 'show_card']);
  assert.deepEqual(names({ maps: true, weather: true }), [
    'get_client_location',
    'get_weather',
    'map_search',
    'show_card',
  ]);
  const template = dailySpec({}, 'en', true).prompt;
  assert(!renderTask(template).includes('{{'));
  assert.match(renderTask(template, 0), /UTC time: 1970-01-01T00:00:00Z/);
  const phone = { platform: 'iPhone', userAgent: 'Mobile', maxTouchPoints: 5 };
  assert.match(renderTask(template, 0, phone), /Prompt Profile: mobile_web_ios/);
  assert.equal(renderTask('{{unix_timestamp}} {{example}}', 1000), '1 {{example}}');
});
test('Forecast IDs persist only in the current call. Only show_card displays results.', async () => {
  const shown = [];
  const runner = () =>
    dailyRunner(
      'zh',
      'zh',
      new AbortController().signal,
      (c) => shown.push(c),
      async () => ({
        city: '杭州',
        localtime: '2026-01-01 12:00',
        reports: [
          { date: '2026-01-01', high: 0, condition: '晴' },
          { date: '2026-01-02', high: 3, condition: '多云' },
        ],
      }),
    );
  const call = runner();
  for (const first of ['w1', 'w3']) {
    const r = await call('get_weather', { city: '杭州', extensions: 'all' });
    assert.equal(r.cards[0].card_id, first);
  }
  assert.equal(shown.length, 0);
  await call('show_card', { card_id: 'w1' });
  assert.equal(shown[0].high, 0);
  await assert.rejects(runner()('show_card', { card_id: 'w1' }));
  await assert.rejects(call('show_card', { card: { type: 'html' } }));
});
test('Weather cards use city-local dates and ignore duplicate days and missing values', async () => {
  const shown = [];
  const call = dailyRunner(
    'en',
    'zh',
    new AbortController().signal,
    (c) => shown.push(c),
    async (name, args) => {
      assert.equal(name, 'get_weather');
      assert.deepEqual(args, { city: 'Shanghai', extensions: 'all' });
      return {
        city: 'Shanghai',
        localtime: '2026-02-22 23:55',
        reports: [
          { date: '2026-02-30', condition: 'Sunny', high: 8 },
          { date: '2026-02-23', condition: 'Sunny', high: '暂无' },
          { date: '2026-02-23', condition: 'Sunny', low: 0 },
          { date: '2026-02-22', condition: 'Sunny', low: -2, high: 3 },
          { date: '2026-02-22', condition: 'Sunny', high: 3 },
        ],
      };
    },
  );
  const result = await call('get_weather', { city: 'Shanghai', extensions: 'all' });
  assert.deepEqual(
    result.cards.map((c) => c.label),
    ['Today', 'Tomorrow'],
  );
  for (const item of result.cards) await call('show_card', item);
  assert.equal(shown[0].low, -2);
  assert.equal(shown[0].high, 3);
  assert.equal(shown[1].low, 0);
});
test('WeatherAPI works without AMap, restricts query parameters and never falls back to maps', async (t) => {
  const env = { WEATHERAPI_BASE_URL: 'https://example.org/v1/', WEATHERAPI_KEY: 'test-only' };
  const signal = new AbortController().signal;
  const run = (args, lang = 'zh') =>
    execute(env, { name: 'get_weather', arguments: args, options: { lang } }, signal);
  const urls = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    urls.push(url);
    if (urls.length > 2) return Response.json({ error: 'test-only' }, { status: 403 });
    return Response.json({
      location: { name: 'Shanghai', localtime: '2026-01-01 12:01' },
      current: { temp_c: 0, wind_dir: 'SE', wind_kph: 0, condition: { text: '晴' } },
      forecast: {
        forecastday: [
          {
            date: '2026-01-01',
            day: { mintemp_c: -3, maxtemp_c: 0, condition: { text: 'Sunny' } },
            hour: ['extra'],
          },
        ],
      },
    });
  });
  assert((await run({ city: '310000' })).error);
  const live = JSON.parse((await run({ city: '上海市', key: 'bad', unsafe: true })).content);
  assert.equal(urls[0].pathname, '/v1/current.json');
  assert.deepEqual(Object.fromEntries(urls[0].searchParams), {
    key: 'test-only',
    q: '上海',
    lang: 'zh',
  });
  assert.equal(live.reports[0].temp, 0);
  assert.equal(live.reports[0].windKph, 0);
  const shown = [];
  const call = dailyRunner(
    'zh',
    'en',
    signal,
    (card) => shown.push(card),
    async () => live,
  );
  const result = await call('get_weather', { city: '上海' });
  await call('show_card', result.cards[0]);
  assert.equal(shown[0].wind, '东南风');
  assert.equal(shown[0].temp, 0);
  const forecast = await run({ city: 'Shanghai', extensions: 'all', days: 10 }, 'en');
  assert.equal(urls[1].pathname, '/v1/forecast.json');
  assert.equal(urls[1].searchParams.get('lang'), 'en');
  assert.equal(urls[1].searchParams.get('days'), '3');
  assert.equal(JSON.parse(forecast.content).reports[0].low, -3);
  assert(!forecast.content.includes('extra'));
  Object.assign(env, { AMAP_BASE_URL: 'https://maps.example.org', AMAP_API_KEY: 'other' });
  assert.deepEqual(await run({ city: 'London' }), { content: '', error: 'HTTP 403' });
  assert((await execute(env, { name: 'maps_weather', arguments: { city: '北京' } }, signal)).error);
  assert.equal(urls.length, 3);
});
test('AMap resolves regions live and respects country qualifiers, aliases and leading zeros', async () => {
  const { amapCity } = await load('daily/amapCity');
  const results = {
    London: ['840480106', '826011100', '124092008'],
    伦敦: ['826011100', '124092008'],
    Canada: ['840624204', '124000000'],
    加拿大: ['124000000'],
    Berlin: ['840121120', '222030800', '276110000'],
    Vienna: ['840240917', '840384307'],
    Tirol: ['040070000'],
    Georgia: ['268000000', '840430000'],
    Osaka: ['392260000', '392261900'],
  };
  const query = async (name, { keywords }) => {
    assert.equal(name, 'maps_district');
    return { districts: results[keywords]?.map((adcode) => ({ adcode })) };
  };
  for (const [city, expected] of [
    ['London', '826011100'],
    ['London, Canada', '124092008'],
    ['加拿大伦敦', '124092008'],
    ['Berlin', '276110000'],
    ['Vienna', '040090000'],
    ['Tirol', '040070000'],
    ['Osaka', '392261900'],
    ['上海市', '上海市'],
  ])
    assert.equal(await amapCity(city, true, query), expected);
  for (const [city, expected] of [
    ['', ''],
    ['040070000', '040070000'],
    ['Beijing, China', '110000'],
    ['河南省', '河南省'],
  ])
    assert.equal(await amapCity(city, true, assert.fail), expected);
  await assert.rejects(amapCity('Georgia', true, query), /Confirm the city/);
  await assert.rejects(amapCity('Berlin, Canada', false, query), /请确认城市/);
  await assert.rejects(amapCity('Unknown', false, query), /请确认城市/);
  const unavailable = async () => {
    throw Error('AMap 10012');
  };
  assert.equal(await amapCity('北京', false, unavailable), '北京');
  assert.equal(await amapCity('NYC', true, unavailable), '840384500');
  await assert.rejects(amapCity('Berlin', true, unavailable), /AMap 10012/);
  await assert.rejects(
    amapCity('Tokyo', true, async () => {
      throw new DOMException('Cancelled', 'AbortError');
    }),
    { name: 'AbortError' },
  );
});

test('AMap reuses a city within a route and refreshes it for the next search', async () => {
  const lookups = [];
  const query = async (name, args) => {
    if (name === 'maps_district') {
      lookups.push(args.keywords);
      return { districts: [{ adcode: lookups.length === 1 ? '040070000' : '040080000' }] };
    }
    if (name === 'maps_geo') {
      assert.equal(args.city, '040070000');
      return { geocodes: [{ location: args.address === 'A' ? '11,47' : '12,47' }] };
    }
    if (name === 'maps_direction_driving')
      return { route: { paths: [{ distance: 50, duration: 5 }] } };
    assert.equal(name, 'maps_text_search');
    assert.equal(args.city, '040080000');
    return { pois: [{ location: '11,47', name: 'Cafe' }] };
  };
  await mapLookup(
    { operation: 'route', origin: 'A', destination: 'B', city: 'Tirol' },
    query,
    true,
  );
  await mapLookup({ operation: 'search', query: 'Cafe', city: 'Tirol' }, query, true);
  assert.deepEqual(lookups, ['Tirol', 'Tirol']);
});

test('AMap district proxy fixes the endpoint and returns only district codes', async (t) => {
  const env = { AMAP_BASE_URL: 'https://example.org', AMAP_API_KEY: 'test-only' };
  const run = (args) =>
    execute(env, { name: 'maps_district', arguments: args }, new AbortController().signal);
  const mock = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.pathname, '/v5/district/global');
    assert.equal(options.redirect, 'error');
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      key: 'test-only',
      keywords: 'Tirol',
      subdistrict: '0',
      offset: '100',
    });
    return Response.json({ status: '1', districts: [{ adcode: '040070000', center: '11,47' }] });
  });
  assert((await run({ keywords: '' })).error);
  assert((await run({ keywords: 'x'.repeat(121) })).error);
  const response = await run({ keywords: 'Tirol', key: 'bad', subdistrict: '3', offset: '999' });
  assert.deepEqual(JSON.parse(response.content), { districts: [{ adcode: '040070000' }] });
  assert.equal(mock.mock.callCount(), 1);
});

test('AMap routes and nearby search use the requested operation and bounded radius', async () => {
  for (const [mode, service] of [
    ['cycling', 'bicycling'],
    ['driving', 'driving'],
    ['walking', 'walking'],
    ['transit', 'transit_integrated'],
  ]) {
    const route = await mapLookup(
      { operation: 'route', mode, origin: '121,31', destination: '122,31', city: '上海' },
      async (name, args) => {
        assert.equal(name, 'maps_direction_' + service);
        assert.equal('city' in args, mode === 'transit');
        const path = {
          distance: '190',
          duration: '80',
          steps: [{ instruction: 'Turn left', polyline: '121,31;122,31' }],
        };
        return mode === 'cycling'
          ? { data: { paths: [path] } }
          : { route: mode === 'transit' ? { transits: [path] } : { paths: [path] } };
      },
      false,
    );
    assert.equal(route.routes[0].path.length, 2);
    assert.equal(route.routes[0].distanceMeters, 190);
  }
  const map = await mapLookup(
    { operation: 'nearby', query: 'café', radius: 99000, latitude: 31, longitude: 121 },
    async (name, args) => {
      assert.equal(name, 'maps_around_search');
      assert.equal(args.radius, '50000');
      return { pois: [{ name: 'Café', location: args.location }] };
    },
    true,
  );
  assert.equal(map.markers[0].distanceMeters, 0);
});
test('Tool proxy rejects unknown operations, strips non-whitelisted fields and retries AMap language fallback', async (t) => {
  const env = { AMAP_BASE_URL: 'https://example.org', AMAP_API_KEY: 'test-only' };
  const signal = new AbortController().signal;
  assert((await execute(env, { name: 'other', arguments: {} }, signal)).error);
  assert((await execute(env, { name: 'maps_static_map', arguments: { zoom: 99 } }, signal)).error);
  let n = 0;
  t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(url.searchParams.get('langCode'), ++n === 1 ? 'en' : null);
    assert.equal(url.searchParams.get('key'), 'test-only');
    assert.equal(url.searchParams.has('unsafe'), false);
    return Response.json(n === 1 ? { infocode: '10012' } : { status: '1', pois: [] });
  });
  const res = await execute(
    env,
    {
      name: 'maps_text_search',
      arguments: { keywords: 'tea', unsafe: 'x', key: 'wrong' },
      options: { lang: 'en' },
    },
    signal,
  );
  assert(!res.error);
  assert.equal(n, 2);
});
test('IQS limits excerpts and removes links before returning to the model', async () => {
  const data = compactSearch('abc', {
    pageItems: Array(8).fill({ title: 'news', link: 'https://example.org', snippet: 'x'.repeat(400) }),
  });
  assert.equal(data.results.length, 6);
  assert.equal(data.results[0].snippet.length, 320);
  const run = dailyRunner('zh', 'en', new AbortController().signal, assert.fail, async (name, args) => {
    assert.equal(name, 'iqs_search');
    assert.deepEqual(args, { query: 'abc' });
    return data;
  });
  assert(!JSON.stringify(await run('web_search', { query: 'abc' })).includes('https://'));
});
test('IQS handles nested results, answer boxes, sources, dates and field aliases', () => {
  const data = compactSearch('北京', {
    pageItems: [],
    data: {
      knowledgeGraph: { name: '北京', description: '城市' },
      results: [
        null,
        { summary: 'ignore' },
        {
          name: '新闻',
          url: 'https://WWW.Example.org/story',
          description: '🌏'.repeat(321),
          publishedDate: 'today',
        },
        {
          title: '原文',
          source: '报纸',
          hostname: 'ignored',
          content: '正文',
          mainText: 'ignored',
          publishTime: 'yesterday',
        },
      ],
    },
  });
  assert.deepEqual(JSON.parse(JSON.stringify(data)), {
    query: '北京',
    provider: 'iqs-search',
    answer_box: '北京: 城市',
    results: [
      {
        title: '新闻',
        url: 'https://WWW.Example.org/story',
        snippet: '🌏'.repeat(320),
        source: 'example.org',
        published_at: 'today',
      },
      { title: '原文', source: '报纸', snippet: '正文', published_at: 'yesterday' },
    ],
  });
  assert.equal(
    compactSearch('test', { result: { answerBox: '文'.repeat(350) } }).answer_box.length,
    320,
  );
  assert.throws(() => compactSearch('test', { error_code: 'failed', pageItems: [] }));
  const empty = { requestId: 'r', pageItems: [] };
  assert.deepEqual(compactSearch('test', empty), empty);
});
test('Tavily keeps URLs and scores, filters invalid results and shares the Unicode excerpt budget', () => {
  const long = '🌏'.repeat(800);
  const body = {
    query: ' demo ',
    answer: 'ignored',
    images: ['ignored'],
    results: [
      { title: 'skip' },
      {
        url: 'https://example.org',
        link: 'ignored',
        title: 'A',
        content: 'ok',
        snippet: 'ignored',
        score: 0,
        published_date: 'today',
        raw_content: 'ignored',
      },
      ...Array(7).fill({ link: 'https://example.com', snippet: long }),
    ],
  };
  const data = JSON.parse(JSON.stringify(compactTavily(body)));
  assert.equal(data.query, 'demo');
  assert.doesNotMatch(JSON.stringify(data), /ignored|skip/);
  assert.deepEqual(data.results[0], {
    url: 'https://example.org',
    title: 'A',
    content: 'ok',
    score: 0,
    published_date: 'today',
  });
  assert.equal(data.results[1].url, 'https://example.com');
  assert.equal(data.results.length, 8);
  assert.equal(data.results[1].content, '🌏'.repeat(428));
  assert.equal(
    data.results.reduce((n, row) => n + [...row.content].length, 0),
    3000,
  );
  assert.equal(
    compactTavily({ results: body.results.slice(0, 3) }).results[1].content,
    '🌏'.repeat(500),
  );
  assert.deepEqual(compactTavily({ query: 'x', results: [] }), { query: 'x', results: [] });
  for (const bad of [
    { results: null },
    { error: 'failed', results: [] },
    { detail: { error: 'failed' }, results: [] },
    { detail: { message: 'failed' }, results: [] },
  ])
    assert.throws(() => compactTavily(bad));
});
test('English calls use the configured Tavily endpoint with restricted search parameters', async (t) => {
  const env = {
    TAVILY_SEARCH_URL: 'https://example.org/custom',
    TAVILY_API_KEY: 'test-only',
    IQS_SEARCH_URL: 'https://example.org/iqs',
    IQS_API_KEY: 'other',
  };
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(url, env.TAVILY_SEARCH_URL);
    assert.equal(opts.headers.Authorization, 'Bearer test-only');
    assert.equal(opts.redirect, 'error');
    const body = JSON.parse(opts.body);
    sent.push(body);
    return Response.json({
      query: body.query,
      results: [{ url: 'https://example.org/page', content: 'summary', raw_content: 'private' }],
    });
  });
  const controller = new AbortController();
  const run = dailyRunner('en', 'zh', controller.signal, assert.fail, async (name, args) => {
    assert.equal(name, 'tavily_search');
    const result = await execute(env, { name, arguments: args }, controller.signal);
    if (result.error) throw Error(result.error);
    return JSON.parse(result.content);
  });
  const response = await run('tavily_search', {
    query: ' 北京 ',
    topic: 'news',
    max_results: '11',
    time_range: 'week',
    include_domains: ['example.org'],
    exclude_domains: ['test.org'],
    api_key: 'ignored',
    include_raw_content: true,
  });
  assert.deepEqual(response, {
    query: '北京',
    results: [{ url: 'https://example.org/page', content: 'summary' }],
  });
  assert.deepEqual(sent[0], {
    query: '北京',
    topic: 'news',
    max_results: 10,
    time_range: 'week',
    include_domains: ['example.org'],
    exclude_domains: ['test.org'],
    search_depth: 'advanced',
    chunks_per_source: 1,
    include_answer: false,
    include_raw_content: false,
  });
  await run('tavily_search', { query: '北京' });
  assert.equal(sent[1].country, 'china');
  assert.equal(sent[1].max_results, 5);
  assert.equal(sent[1].topic, 'general');
  await run('tavily_search', { query: 'test', max_results: 0 });
  assert.equal(sent[2].max_results, 1);
  assert.equal(sent[2].country, undefined);
  await assert.rejects(run('web_search', { query: 'x' }));
  for (const args of [{}, { query: 'x', topic: 'other' }, { query: 'x', time_range: 'hour' }])
    await assert.rejects(run('tavily_search', args));
  assert.equal(
    (
      await execute(
        { ...env, TAVILY_API_KEY: '' },
        { name: 'tavily_search', arguments: { query: 'x' } },
        controller.signal,
      )
    ).error,
    'Tool unavailable',
  );
  assert.equal(sent.length, 3);
});
test('Fruit batches cannot cut a replacement after a player intervenes', () => {
  const game = new Orchard();
  const [a, b] = game.fruits;
  const combo = game.run('game slice ' + a.id + ' ' + b.id, 3100);
  assert.equal(game.score, a.points);
  assert(game.playerCut(b, 3200));
  assert(!combo.next(3300).ok);
  assert.equal(game.cuts, 1);
  assert.equal(game.playerScore, b.points);
  assert(!game.run('game slice 1 1', 3500).ok);
  assert(!game.run('game slice 1', 60000).ok);
});
test('Judge bounds and story schema', () => {
  assert.equal(readAnswerPoint({ x: -1, y: 350 }), undefined);
  assert.deepEqual(readAnswerPoint({ x: 1000, y: 0 }), { x: 1000, y: 0 });
  assert.deepEqual(addTime({ start_time: '23:30', duration_minutes: 90 }, 'zh'), {
    day_offset: 1,
    end_time: '01:00',
  });
  assert.throws(() => addTime({ start_time: '24:15', duration_minutes: 10 }, 'zh'));
  assert.equal(parse('finish_story', { title: 'a' }), undefined);
  assert.equal(parse('save_page', { text: '  text  ' }).text, 'text');
});

test('Orb preserves pose through rapid changes and settles in the requested state', async () => {
  const { createOrbMotion } = await vite.ssrLoadModule('/src/orb/orbMotion.ts');
  const motion = createOrbMotion('idle');
  let clock = 0;
  for (const next of ['listening', 'querying', 'speaking', 'querying', 'idle', 'speaking']) {
    clock += 231;
    const before = motion.sample(clock);
    motion.change(next, clock);
    const after = motion.sample(clock);
    assert.deepEqual(after.weights, before.weights);
    assert(Math.abs(Math.cos(after.angle) - Math.cos(before.angle)) < 1e-8);
    assert(Math.abs(after.speed - before.speed) < 1e-8);
  }
  assert.deepEqual(motion.sample(clock + 1100).weights, [0, 0, 0, 1]);
});

test('Playback and queued tools take precedence over input mute', async () => {
  const { createTurn } = await vite.ssrLoadModule('/src/orb/turn.ts');
  const t = createTurn();
  t.beginTool('weather');
  t.beginTool('search');
  assert.equal(t.sample(1, 0, false, false), 'listening');
  assert.equal(t.sample(1.3, 0, true, false), 'tooling');
  t.endTool('weather');
  assert.equal(t.sample(1.5, 3, true, false), 'speaking');
  assert.equal(t.sample(3.1, 3, true, false), 'speaking');
  assert.equal(t.sample(3.3, 3, true, false), 'tooling');
  t.endTool('search');
  assert.equal(t.sample(3.4, 3, true, false), 'muted');
});

test('Every call mode enables the same sliding context window', () => {
  for (const ordinary of [false, true])
    for (const video of [false, true]) {
      const { config } = init({ scene: 'daily', language: 'zh' }, video, 'task', [], { ordinary }).payload;
      const { sliding_window_mode, context_max_tokens, context_low_tokens, text_sink, text_sliding_window } =
        config;
      assert.deepEqual(
        [sliding_window_mode, context_max_tokens, context_low_tokens, text_sink, text_sliding_window],
        ['kv_surgery', 131072, 114688, 512, 512],
      );
    }
});

test('Video quality links resolution and slicing only for the selected source before a call', async () => {
  const { initial, updateVision } = await vite.ssrLoadModule('/src/preferences.ts');
  assert.deepEqual(initial.tools, {
    cameraWidth: 640,
    screenWidth: 640,
    slices: 2,
    jpeg: 0.7,
    adaptive: false,
  });
  assert.deepEqual(initial.plain, initial.tools);
  const hd = updateVision(initial.tools, { cameraWidth: 1280 }, false, false);
  assert.equal(hd.slices, 4);
  assert.equal(updateVision(hd, { screenWidth: 640 }, false, false).slices, 4);
  assert.equal(updateVision(hd, { screenWidth: 640 }, true, false).slices, 2);
  const inCall = updateVision(hd, { cameraWidth: 640, adaptive: true }, false, true);
  assert.deepEqual(inCall, { ...initial.tools, slices: 4 });
});
test('Playback buffers the start of a turn once and respects zero delay', async () => {
  const {
    initial: { shared },
  } = await vite.ssrLoadModule('/src/preferences.ts');
  const { PlaybackQueue } = await vite.ssrLoadModule('/src/playback.ts');
  assert.equal(shared.buffer, true);
  assert.equal(shared.delay, 200);
  const queue = new PlaybackQueue();
  const chunk = new Float32Array(24000).fill(1);
  assert.equal(queue.schedule(1, chunk, 24000, shared.delay), 1.2);
  assert.equal(queue.schedule(1.1, chunk, 24000, shared.delay), 2.2);
  assert.equal(queue.schedule(4, chunk, 24000, shared.delay), 4.2);
  assert.equal(chunk[0], 0);
  assert.equal(queue.schedule(6, chunk, 24000, shared.delay), 6.28);
  queue.finish();
  assert.equal(queue.schedule(8, chunk, 24000, 0), 8);
  assert.equal(queue.schedule(10, chunk, 24000, 0), 10);
});
test('Ordinary and tool duplex honor audio-only and adaptive vision settings', () => {
  for (const ordinary of [true, false]) {
    const opts = { ordinary, adaptive: true, slices: 4 };
    const spec = (video) => init({ scene: 'daily', language: 'en' }, video, 'task', [], opts).payload;
    const audio = spec(false);
    assert.equal(audio.max_slice_nums, undefined);
    assert.equal(audio.config.strategy_hd, undefined);
    const video = spec(true);
    assert.equal(video.config.strategy_hd, true);
    assert.equal(video.config.strategy_hd_max_slice_nums, 4);
    assert.equal(video.max_slice_nums, ordinary ? 1 : undefined);
    assert.equal(video.voice, 'en');
    if (ordinary) {
      const reference = { wav: 'wav', pcm: 'pcm' };
      const voiced = init({ scene: 'daily', language: 'en' }, false, '', [], { ...opts, reference });
      assert.equal(voiced.payload.ref_audio_base64, 'pcm');
      assert.equal(video.system_prompt, 'Streaming Omni Conversation.');
      assert.equal(video.config.speak_threshold, 0.3);
      assert.equal(video.fc_duplex, undefined);
    } else {
      assert.equal(video.fc_duplex, true);
      assert.equal(video.system.segments[1].text, 'task');
    }
  }
});

const { createUnitLog, groupUnits } = await vite.ssrLoadModule('/src/units.ts');
test('Units match inputs by kind, merge streamed actions and keep media out of history', () => {
  let units = [];
  const log = createUnitLog((next) => (units = next));
  const send = (event, extra = {}) =>
    log.receive({ type: 'response.' + event, unit_index: 1, ...extra });
  send('unit.started');
  assert.equal(groupUnits(units).length, 0);
  log.input('event', 'id', 'Note');
  log.input(
    'tool_result',
    'id',
    JSON.stringify({
      temp: 25,
      audio_base64: 'private',
      api_key: 'private',
      url: 'https://example.org?token=private',
    }),
  );
  send('unit.started', {
    standalone_events: [{ event_id: 'id' }],
    tool_events: [{ tool_call_id: 'id' }],
  });
  const initial = units[0];
  for (const text of ['hello', ' world'])
    send('spoken.delta', { steps: [{ kind: 'text', text }], audio: 'private' });
  send('spoken.end', { reason: 'turn_eos' });
  send('think.delta', { delta: 'partial' });
  send('think.end', { full_text: 'final' });
  send('tool_call.begin', { tool_call_id: 'a' });
  send('tool_call.delta', { tool_call_id: 'a', delta: '{"x":' });
  send('tool_call.delta', { tool_call_id: 'a', delta: '2}' });
  send('tool_call.done', { tool_call_id: 'a', call: { name: 'point_at', arguments: { x: 2 } } });
  send('tool_call.done', { tool_call_id: 'b', call: { name: 'other', arguments: { answer: 3 } } });
  send('non_spoken.end', { reason: 'done' });
  send('unit.committed');
  send('unit.metrics', { audio: 'private' });
  assert.equal(units.length, 1);
  assert.equal(initial.spoken, '');
  assert.equal(units[0].spoken, 'hello world');
  assert.equal(units[0].inputs[0].text, 'Note');
  assert.equal(JSON.parse(units[0].inputs[1].text).temp, 25);
  assert.doesNotMatch(JSON.stringify(units), /private/);
  assert.equal(units[0].actionReason, 'done');
  assert.deepEqual(
    units[0].actions.map((a) => a.text),
    ['final', '{"x":2}', '{"answer":3}'],
  );
});
test('Listening groups respect gaps, input events, reconnects and the bounded history', () => {
  let units = [];
  const log = createUnitLog((next) => (units = next));
  const commit = (unit_index) => log.receive({ type: 'response.unit.committed', unit_index });
  for (const index of [3, 1, 2, 5, 6, 7, 8]) commit(index);
  log.receive({
    type: 'response.unit.started',
    unit_index: 6,
    standalone_events: [{ event_id: 'e', content: 'hello' }],
  });
  log.input('event', 'e', 'old');
  log.receive({ type: 'session.created' });
  commit(9);
  commit(10);
  log.receive({
    type: 'response.unit.started',
    unit_index: 10,
    standalone_events: [{ event_id: 'e', content: 'new' }],
  });
  assert.equal(units.at(-1).inputs[0].text, 'new');
  assert.deepEqual(
    groupUnits(units).map((group) => group.map((unit) => unit.index)),
    [[1, 2, 3], [5], [6], [7, 8], [9], [10]],
  );
  commit(1);
  assert.equal(units.filter((unit) => unit.index === 1).length, 2);
  for (let i = 11; i < 150; i++) commit(i);
  assert.equal(units.length, 120);
  assert.equal(units[0].index, 30);
});
