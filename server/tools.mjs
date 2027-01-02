/** 模型继续使用日常助手的五种工具。下列映射仅在电脑端使用。 */
const maps = new Map([
  ['maps_district', ['v5/district/global', ['keywords']]],
  ['maps_geo', ['v3/geocode/geo', ['address', 'city']]],
  ['maps_regeocode', ['v3/geocode/regeo', ['location']]],
  ['maps_text_search', ['v3/place/text', ['keywords', 'city']]],
  ['maps_around_search', ['v3/place/around', ['keywords', 'location', 'radius']]],
  ['maps_direction_driving', ['v3/direction/driving', ['origin', 'destination']]],
  ['maps_direction_walking', ['v3/direction/walking', ['origin', 'destination']]],
  ['maps_direction_bicycling', ['v4/direction/bicycling', ['origin', 'destination']]],
  [
    'maps_direction_transit_integrated',
    ['v3/direction/transit/integrated', ['origin', 'destination', 'city', 'cityd']],
  ],
]);

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

async function upstream(url, options, signal) {
  const res = await fetch(url, { ...options, signal, redirect: 'error' });
  if (!res.ok) throw new ToolFailure('HTTP ' + res.status);
  return res.json();
}

class ToolFailure extends Error {}

async function weather(env, args, language, signal) {
  // “上海市”会被匹配到日本，中文城市去掉市后缀及混写的国家限定。
  const city = text(args.city)
    .replace(/^中国[，,\s]*/, '')
    .replace(/([\u3400-\u9fff])\s*[,，]\s*(中国|China)$/i, '$1')
    .replace(/^([\u3400-\u9fff]{2,})市$/, '$1');
  if (!city || city.length > 120 || !/\p{L}/u.test(city) || /[:/]/.test(city))
    throw new ToolFailure('Please specify a city name');
  const forecast = args.extensions === 'all';
  const url = new URL(
    forecast ? 'forecast.json' : 'current.json',
    env.WEATHERAPI_BASE_URL.replace(/\/+$/, '') + '/',
  );
  url.search = new URLSearchParams({
    key: env.WEATHERAPI_KEY,
    q: city,
    lang: language === 'en' ? 'en' : 'zh',
  });
  if (forecast) url.searchParams.set('days', '3');
  const body = await upstream(url, {}, signal);
  const { name, region, country, localtime } = body.location ?? {};
  const current = body.current;
  const days = body.forecast?.forecastday;
  if (!name || (forecast ? !Array.isArray(days) || !days.length : !current))
    throw new ToolFailure('WeatherAPI returned no weather data');
  // 仅保留卡片和口述所需的数据，跳过逐小时预报、图标链接等。
  const reports = forecast
    ? days.slice(0, 3).map(({ date, day }) => ({
        date,
        condition: text(day.condition?.text),
        high: day.maxtemp_c,
        low: day.mintemp_c,
        humidity: day.avghumidity,
        maxWindKph: day.maxwind_kph,
        rainChance: day.daily_chance_of_rain,
      }))
    : [
        {
          date: current.last_updated,
          condition: text(current.condition?.text),
          temp: current.temp_c,
          feelsLike: current.feelslike_c,
          humidity: current.humidity,
          wind: current.wind_dir,
          windKph: current.wind_kph,
        },
      ];
  return { provider: 'weatherapi', city: name, region, country, localtime, unit: '°C', reports };
}

async function amap(env, name, args, language, signal) {
  const [path, keys] = maps.get(name);
  const url = new URL(path, env.AMAP_BASE_URL.replace(/\/+$/, '') + '/');
  url.searchParams.set('key', env.AMAP_API_KEY);
  for (const key of keys) {
    const value = text(args[key]);
    if (value) url.searchParams.set(key, value);
  }
  if (name === 'maps_district') {
    const keywords = text(args.keywords);
    if (!keywords || keywords.length > 120) throw new ToolFailure('Invalid district name');
    // Common names (e.g. Berlin) can fill the first 20 results with unrelated districts.
    url.searchParams.set('offset', '100');
    url.searchParams.set('subdistrict', '0');
  }
  if (path.startsWith('v3/place/')) {
    url.searchParams.set('offset', '10');
    url.searchParams.set('extensions', 'base');
  }
  const english =
    language === 'en' && (path.startsWith('v3/place/') || name.startsWith('maps_direction_'));
  if (english) url.searchParams.set('langCode', 'en');
  let body = await upstream(url, {}, signal);
  // 未开通英文服务时在同一超时预算内按默认语言重试一次。
  if (english && [body.infocode, body.errcode].some((code) => String(code) === '10012')) {
    url.searchParams.delete('langCode');
    body = await upstream(url, {}, signal);
  }
  const ok = path.startsWith('v4/') ? String(body.errcode) === '0' : String(body.status) === '1';
  if (!ok) {
    const code = String(body.infocode ?? body.errcode ?? '');
    throw new ToolFailure(/^\d+$/.test(code) ? 'AMap ' + code : 'AMap request failed');
  }
  if (name === 'maps_district') {
    const districts = Array.isArray(body.districts) ? body.districts : [];
    return { districts: districts.map(({ adcode }) => ({ adcode })) };
  }
  return body;
}

/** 只供卡片按视口加载底图，不加入模型可调用的工具或会话正文。 */
async function staticMap(env, args, signal) {
  const { location, size, scale, zoom } = args;
  if (
    Object.keys(args).length !== 4 ||
    typeof location !== 'string' ||
    !/^-?\d{1,3}(\.\d{1,6})?,-?\d{1,2}(\.\d{1,6})?$/.test(location) ||
    typeof size !== 'string' ||
    !/^[1-9]\d{0,3}\*[1-9]\d{0,3}$/.test(size) ||
    !Number.isInteger(zoom) ||
    zoom < 1 ||
    zoom > 17 ||
    scale !== 1
  )
    throw new ToolFailure('Invalid map viewport');
  const [lng, lat] = location.split(',').map(Number);
  if (Math.abs(lng) > 180 || Math.abs(lat) > 90 || size.split('*').some((n) => Number(n) > 1024))
    throw new ToolFailure('Invalid map viewport');

  const url = new URL('v3/staticmap', env.AMAP_BASE_URL.replace(/\/+$/, '') + '/');
  url.search = new URLSearchParams({ key: env.AMAP_API_KEY, location, size, zoom, scale });
  const response = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(6000)]),
    redirect: 'error',
  });
  const mimeType = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (!response.ok || !response.body || !['image/png', 'image/jpeg'].includes(mimeType)) {
    await response.body?.cancel();
    throw new ToolFailure('Map unavailable');
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.length;
    if (length > 8 * 1024 * 1024) throw new ToolFailure('Map too large');
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  const signature = Buffer.from(mimeType === 'image/png' ? '89504e470d0a1a0a' : 'ffd8ff', 'hex');
  if (!bytes.subarray(0, signature.length).equals(signature)) throw new ToolFailure('Invalid map image');
  return { content: '', image: { mimeType, data: bytes.toString('base64') } };
}

// Both providers count Unicode code points, including characters outside the BMP.
function first(...values) {
  return values.map(text).find(Boolean) || '';
}

function excerpt(value, limit) {
  return [...value].slice(0, limit).join('');
}

function answerBox(containers) {
  for (const data of containers) {
    for (const box of [
      data.answerBox,
      data.answer_box,
      data.answer,
      data.knowledgeGraph,
      data.knowledge_graph,
    ]) {
      if (!box) continue;
      const answer =
        text(box) ||
        [first(box.title, box.name), first(box.answer, box.snippet, box.description, box.result)]
          .filter(Boolean)
          .join(': ');
      if (answer) return excerpt(answer, 320);
    }
  }
}

function checkSearch(body, hasResults) {
  if (
    !body ||
    body.error ||
    body.detail?.error ||
    (!hasResults && first(body.detail?.message, body.detail?.msg))
  )
    throw new ToolFailure('Search failed');
}

// Keep source links until the IQS response is prepared for the model.
export function compactSearch(query, body) {
  if (!body || body.errorCode || body.error_code) throw new ToolFailure('IQS search failed');
  const containers = [body, body.result, body.data].filter(Boolean);
  const lists = containers.flatMap((data) =>
    [data.organic, data.organic_results, data.results, data.pageItems, data.items].filter(Array.isArray),
  );
  const box = answerBox(containers);
  const items = lists.find((list) => list.length) || [];
  checkSearch(body, items.length || box);
  const results = [];
  for (const item of items) {
    if (!item) continue;
    const title = first(item.title, item.name);
    const url = first(item.link, item.url);
    if (!title && !url) continue;
    const source =
      first(item.source, item.siteName, item.hostname, item.displayedLink, item.displayLink) ||
      (URL.canParse(url) && new URL(url).hostname.toLowerCase().replace(/^www\./, ''));
    const snippet = first(item.snippet, item.description, item.summary, item.content, item.mainText);
    results.push({
      title: title || undefined,
      url: url || undefined,
      snippet: snippet ? excerpt(snippet, 320) : undefined,
      source: source || undefined,
      published_at:
        first(
          item.publishedTime,
          item.publishTime,
          item.published_date,
          item.publishedDate,
          item.published_at,
          item.date,
        ) || undefined,
    });
    if (results.length === 6) break;
  }
  if (!results.length && !box) return body;
  return {
    query: first(query, body.query, body.searchParameters?.q, body.searchParameters?.query) || undefined,
    provider: 'iqs-search',
    answer_box: box,
    results,
  };
}

function tavilyParams(query, args) {
  const topic = text(args.topic) || 'general';
  const period = text(args.time_range);
  if (!['general', 'news'].includes(topic)) throw new ToolFailure('Invalid search topic');
  if (period && !['day', 'week', 'month', 'year'].includes(period))
    throw new ToolFailure('Invalid search time range');
  const count =
    typeof args.max_results === 'number'
      ? Math.trunc(args.max_results)
      : /^[+-]?\d+$/.test(text(args.max_results))
        ? Number(args.max_results)
        : 5;
  const params = {
    query,
    topic,
    max_results: Math.max(1, Math.min(10, count)),
    search_depth: 'advanced',
    chunks_per_source: 1,
    include_answer: false,
    include_raw_content: false,
  };
  if (period) params.time_range = period;
  for (const key of ['include_domains', 'exclude_domains']) {
    if (!Array.isArray(args[key])) continue;
    const domains = args[key].map(text).filter(Boolean);
    if (domains.length) params[key] = domains;
  }
  if (topic === 'general' && /[\u4e00-\u9fff]/u.test(query)) params.country = 'china';
  return params;
}

export function compactTavily(body) {
  if (!Array.isArray(body?.results)) throw new ToolFailure('Tavily search failed');
  checkSearch(body, body.results.length);
  const valid = body.results.filter((item) => first(item?.url, item?.link));
  let remaining = 3000;
  const results = valid.map((item, i) => {
    // Divide the unused budget among the remaining sources in their original order.
    const limit = Math.min(500, Math.floor(remaining / (valid.length - i)));
    const content = excerpt(first(item.content, item.snippet), limit);
    remaining -= [...content].length;
    return {
      url: first(item.url, item.link),
      title: typeof item.title === 'string' ? item.title : undefined,
      content: content || (typeof item.content === 'string' ? '' : undefined),
      score: Number.isFinite(item.score) ? item.score : undefined,
      published_date: typeof item.published_date === 'string' ? item.published_date : undefined,
    };
  });
  return { query: text(body.query), results };
}

async function search(url, key, args, tavily, signal) {
  const query = text(args.query);
  if (!query) throw new ToolFailure('Missing query');
  const params = tavily
    ? tavilyParams(query, args)
    : {
        query,
        engineType: 'CNLiteBasic',
        advancedParams: { numResults: 6 },
        contents: { mainText: false, markdownText: false, summary: false, rerankScore: true },
      };
  const body = await upstream(
    url,
    {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    },
    signal,
  );
  return tavily ? compactTavily(body) : compactSearch(query, body);
}

/** 严格限定允许的工具、请求字段和路径，避免把上游错误中的密钥带给浏览器。 */
export async function execute(env, request, signal) {
  const { name, arguments: args } = request;
  if (!args || typeof args !== 'object' || Array.isArray(args))
    return { content: '', error: 'Invalid arguments' };
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(15000)]);
  try {
    if (name === 'get_weather' && env.WEATHERAPI_BASE_URL && env.WEATHERAPI_KEY)
      return { content: JSON.stringify(await weather(env, args, request.options?.lang, timeout)) };
    if (name === 'maps_static_map' && env.AMAP_BASE_URL && env.AMAP_API_KEY)
      return await staticMap(env, args, signal);
    if (maps.has(name) && env.AMAP_BASE_URL && env.AMAP_API_KEY)
      return { content: JSON.stringify(await amap(env, name, args, request.options?.lang, timeout)) };
    if (name === 'iqs_search' || name === 'tavily_search') {
      const tavily = name === 'tavily_search';
      const url = tavily ? env.TAVILY_SEARCH_URL : env.IQS_SEARCH_URL;
      const key = tavily ? env.TAVILY_API_KEY : env.IQS_API_KEY;
      if (url && key) return { content: JSON.stringify(await search(url, key, args, tavily, timeout)) };
    }
    return { content: '', error: 'Tool unavailable' };
  } catch (error) {
    return {
      content: '',
      error: error instanceof ToolFailure ? error.message : 'Tool service unavailable',
    };
  }
}
