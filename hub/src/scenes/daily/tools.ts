import { dailyDefinitions } from './dailyDefinitions';
import { dailyTask } from './prompt';
import { weatherNumber, weatherText, weatherCards } from './weatherFields';
import { amapCity } from './amapCity';
import {
  parseAmapLonLat,
  wgs84ToGcj02,
  haversineMeters,
  simplifyRoutePath,
  type WgsPoint,
} from './mcpCoords';
import type { Tool } from '../types';

import { type Data, obj, str, list } from './data';
export type { Data } from './data';
type Lang = 'zh' | 'en';
export interface Config {
  maps: boolean;
  weather: boolean;
  iqs: boolean;
  tavily: boolean;
  ready: boolean;
  model: string;
}
export async function request(name: string, args: Data, signal: AbortSignal, lang: Lang = 'zh') {
  const res = await fetch('/tool', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, arguments: args, options: { lang } }),
    signal,
  });
  if (!res.ok) throw Error('Tool HTTP ' + res.status);
  const result = await res.json();
  if (result.error) throw Error(result.error);
  if (result.image) return result.image as Data;
  return obj(JSON.parse(result.content));
}
const tavilySearch: Tool['function'] = {
  name: 'tavily_search',
  description:
    'Run a web search through the Tavily API and return several web results (title, URL, relevant passage summary, relevance score). Google advanced syntax such as site: is not supported; to restrict sites, use include_domains.',
  parameters: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        description:
          'Search keywords. Use a natural combination of keywords; do not write advanced syntax such as site: or OR.',
      },
      topic: {
        type: 'string',
        enum: ['general', 'news'],
        description:
          'general is an ordinary web search (default); news is a news search, used for recent events and the latest developments, and each returned result carries published_date.',
      },
      time_range: {
        type: 'string',
        enum: ['day', 'week', 'month', 'year'],
        description:
          'Only return results from this time range. Use it for time-sensitive questions such as "recently", "today" or "this week".',
      },
      max_results: {
        type: 'integer',
        minimum: 1,
        maximum: 10,
        description:
          'How many results to return, 1 to 10, default 5. Ask for fewer when the question is very specific; the more results you ask for, the shorter each summary.',
      },
      include_domains: {
        type: 'array',
        items: {
          type: 'string',
        },
        description:
          'Only search within these domains, e.g. ["gov.cn"]. Use it when you need the official version (policies, fee standards, procedures); do not write site: in query.',
      },
      exclude_domains: {
        type: 'array',
        items: {
          type: 'string',
        },
        description: 'Exclude results from these domains.',
      },
    },
    required: ['query'],
  },
  strict: null,
};

export function dailySpec(config: Config, lang: Lang, enabled: boolean) {
  const d = dailyDefinitions[lang];
  const tools: Tool[] = [];
  const add = (fn: Tool['function']) => tools.push({ type: 'function', function: fn });
  if (enabled) {
    if (config.maps) add(d.get_client_location);
    if (config.weather) add(d.get_weather);
    if (config.maps) add(d.map_search);
    add(d.show_card);
    if (lang === 'en' && config.tavily) add(tavilySearch);
    if (lang === 'zh' && config.iqs)
      add({
        name: 'web_search',
        description: '联网搜索最新信息。',
        parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
      });
  }
  return {
    tools,
    prompt: dailyTask(
      lang,
      tools.map((t) => t.function.name),
    ),
  };
}

function point(a: Data, prefix = '') {
  const lat = a[prefix + 'latitude'],
    lon = a[prefix + 'longitude'];
  if (
    typeof lat === 'number' &&
    typeof lon === 'number' &&
    Math.abs(lat) <= 90 &&
    Math.abs(lon) <= 180
  ) {
    const p = wgs84ToGcj02(lat, lon);
    return p.longitude.toFixed(6) + ',' + p.latitude.toFixed(6);
  }
}
function coords(raw: unknown) {
  const p = parseAmapLonLat(raw);
  if (!p) throw Error('Missing coordinates');
  return { latitude: p.latitude, longitude: p.longitude };
}
function required(value: unknown) {
  const text = str(value);
  if (!text) throw Error('Missing location or query');
  return text;
}
type Query = (name: string, args: Data) => Promise<Data>;
export async function mapLookup(a: Data, query: Query, en: boolean) {
  const city = str(a.city),
    operation = str(a.operation).toLowerCase();
  // Reuse a city lookup only within this route, never across map requests.
  const regions = new Map<string, Promise<string>>();
  function resolveCity(name: string) {
    if (!regions.has(name)) regions.set(name, amapCity(name, en, query));
    return regions.get(name)!;
  }
  if (operation === 'route') {
    const mode = str(a.mode ?? a.travel_mode).toLowerCase() || 'driving';
    const service = new Map([
      ['walking', 'walking'],
      ['driving', 'driving'],
      ['transit', 'transit_integrated'],
      ['cycling', 'bicycling'],
    ]).get(mode);
    if (!service) throw Error('Unsupported travel mode');
    const cityd = str(a.destination_city) || city;
    if (mode === 'transit') required(city);
    async function endpoint(role: string, region: string) {
      const name = str(a[role]);
      const explicit = point(a, role + '_');
      let location = explicit;
      if (!location && parseAmapLonLat(name)) location = name;
      if (!location) {
        const geo = await query('maps_geo', {
          address: required(name),
          city: await resolveCity(region),
        });
        const choices = list(geo.geocodes).filter((v) => parseAmapLonLat(v.location));
        const match =
          choices.find((v) => region && str(v.city).replace(/市$/, '') === region.replace(/市$/, '')) ??
          choices[0];
        if (!match) throw Error(en ? 'Confirm the address.' : '请确认城市和详细地址。');
        location = str(match.location);
      }
      const label = role === 'origin' ? (en ? 'Start' : '起点') : en ? 'Destination' : '终点';
      return {
        location,
        marker: {
          id: role,
          name: name && !parseAmapLonLat(name) ? name : label,
          ...(explicit
            ? { latitude: Number(a[role + '_latitude']), longitude: Number(a[role + '_longitude']) }
            : coords(location)),
        },
      };
    }
    const from = await endpoint('origin', city),
      to = await endpoint('destination', cityd);
    const body = await query('maps_direction_' + service, {
      origin: from.location,
      destination: to.location,
      ...(mode === 'transit' ? { city, cityd } : {}),
    });
    const route = obj(body.route ?? body.data);
    const paths = list(route.paths ?? route.transits);
    if (!paths.length) throw Error('AMap returned no route');
    const routes = paths.slice(0, 4).map((p) => {
      const steps: string[] = [],
        path: WgsPoint[] = [];
      function visit(item: Data) {
        const busline = obj(item.departure_stop);
        const line =
          str(item.instruction) ||
          (busline.name
            ? str(item.name) + ' · ' + str(busline.name) + ' → ' + str(obj(item.arrival_stop).name)
            : '');
        if (line) steps.push(line);
        for (const raw of str(item.polyline).split(';')) {
          const pt = parseAmapLonLat(raw);
          if (pt) path.push({ latitude: pt.latitude, longitude: pt.longitude });
        }
        for (const key of ['steps', 'segments', 'buslines'])
          for (const sub of list(item[key])) visit(sub);
        for (const key of ['walking', 'bus', 'railway']) if (item[key]) visit(obj(item[key]));
      }
      visit(p);
      return {
        mode,
        distanceMeters: Number(p.distance),
        durationSeconds: Number(p.duration),
        steps,
        path: simplifyRoutePath(path, 500),
      };
    });
    return {
      title: from.marker.name + ' → ' + to.marker.name,
      markers: [from.marker, to.marker],
      routes,
    };
  }
  const keywords = required(a.query);
  if (operation !== 'nearby' && operation !== 'search') throw Error('Use search, nearby, or route');
  const center = point(a);
  const body =
    operation === 'nearby'
      ? await query('maps_around_search', {
          keywords,
          location: required(center),
          radius: String(Math.min(50000, Math.max(100, Math.round(Number(a.radius) || 5000)))),
        })
      : await query('maps_text_search', { keywords, city: await resolveCity(city) });
  const markers = list(body.pois)
    .filter((p) => parseAmapLonLat(p.location))
    .slice(0, Math.min(10, Math.max(1, Number(a.limit) || 5)))
    .map((p, i) => {
      const loc = coords(p.location);
      return {
        id: str(p.id) || String(i + 1),
        name: str(p.name),
        address: str(p.address),
        ...loc,
        ...(center
          ? {
              distanceMeters: Math.round(
                str(p.distance) !== '' && Number.isFinite(Number(p.distance))
                  ? Number(p.distance)
                  : haversineMeters(
                      Number(a.latitude),
                      Number(a.longitude),
                      loc.latitude,
                      loc.longitude,
                    ),
              ),
            }
          : {}),
      };
    });
  if (!markers.length) throw Error('No places found for ' + keywords);
  return { title: keywords, markers, routes: [] };
}
// Keep map geometry and rendered cards local to one call. Only short references go back.
export function dailyRunner(
  lang: Lang,
  ui: Lang,
  signal: AbortSignal,
  show: (card: Data) => void,
  query: Query = (name, args) => request(name, args, signal, name.startsWith('maps_') ? ui : lang),
) {
  const registry = new Map<string, Data>(),
    count = { w: 0, m: 0 };
  const en = lang === 'en';
  let lastCity: { location: string; city: string } | undefined;
  function save(prefix: 'w' | 'm', card: Data) {
    const id = prefix + ++count[prefix];
    registry.set(id, card);
    return id;
  }
  return async (name: string, a: Data) => {
    switch (name) {
      case 'get_client_location': {
        const loc = await new Promise<GeolocationPosition>((resolve, reject) =>
          navigator.geolocation.getCurrentPosition(
            resolve,
            () =>
              reject(
                Error(en ? 'Location unavailable. Ask for a place.' : '无法定位，请询问用户所在地点。'),
              ),
            { timeout: 9000, maximumAge: 60000 },
          ),
        );
        signal.throwIfAborted();
        const { latitude, longitude, accuracy } = loc.coords;
        const location = required(point({ latitude, longitude }));
        let city = lastCity?.location === location ? lastCity.city : '';
        if (!city) {
          const body = await query('maps_regeocode', { location });
          signal.throwIfAborted();
          const c = obj(obj(body.regeocode).addressComponent);
          const province = str(c.province),
            country = str(c.country);
          city =
            str(c.city) ||
            (/^(北京|上海|天津|重庆)市?$/.test(province) ? province : '') ||
            (country && !/^(中国|China)$/i.test(country) ? province || country : '');
          if (!city) throw Error('Missing location city');
          lastCity = { location, city };
        }
        return {
          status: 'ok',
          message: '',
          timestamp: Date.now(),
          latitude,
          longitude,
          accuracy: Math.round(accuracy) || 28,
          city,
        };
      }
      case 'tavily_search':
        if (!en) throw Error('本次通话未提供此工具。');
        return query('tavily_search', { ...a, query: required(a.query) });
      case 'web_search': {
        if (en) throw Error('Tool unavailable in this call.');
        const data = await query('iqs_search', { query: required(a.query ?? a.q) });
        // An empty search keeps the provider response as is.
        if (!Array.isArray(data.results) || !data.results.length) return data;
        return { ...data, results: list(data.results).map(({ url, link, ...item }) => item) };
      }
      case 'get_weather': {
        const data = await query('get_weather', {
          city: required(a.city),
          extensions: a.extensions === 'all' ? 'all' : 'base',
        });
        const cards = weatherCards(data, en).map((card) => ({
          card_id: save('w', card),
          label: card.dateLabel,
          date: card.date,
        }));
        if (!cards.length) throw Error('WeatherAPI returned no usable weather data');
        return { ...data, cards };
      }
      case 'map_search': {
        const map = await mapLookup(a, query, en);
        const cards = [
          {
            card_id: save('m', { type: 'map', ...map }),
            title: map.title,
            markerCount: map.markers.length,
          },
        ];
        const common = { provider: 'amap', operation: str(a.operation).toLowerCase(), cards };
        return map.routes.length
          ? {
              ...common,
              origin: map.markers[0],
              destination: map.markers[1],
              routes: map.routes.map(({ mode, distanceMeters, durationSeconds }) => ({
                mode,
                distanceMeters,
                durationSeconds,
              })),
            }
          : { ...common, query: a.query, places: map.markers };
      }
      case 'show_card': {
        const id = str(a.card_id);
        const card = id
          ? registry.get(id)
          : obj(typeof a.card === 'string' ? JSON.parse(a.card) : (a.card ?? a));
        if (!card)
          throw Error(
            en
              ? 'unknown card_id: ' +
                  id +
                  '. Only get_weather and map_search results have IDs; for hint/emoji/animation/score/stat/list/choice/custom pass the card object directly.'
              : 'unknown card_id: ' +
                  id +
                  '。只有 get_weather 和 map_search 的结果有编号；hint/emoji/animation/score/stat/list/choice/custom 请直接传 card 对象。',
          );
        const allowed = dailyDefinitions.zh.show_card.parameters.properties.card.properties.type.enum;
        if (
          !id &&
          !allowed.includes(str(card.type)) &&
          !(card.type === 'map' && list(card.markers).length) &&
          !(
            card.type === 'weather' &&
            [card.condition, card.weather, card.desc].some(weatherText) &&
            [card.temp, card.temperature, card.high, card.low].some(
              (v) => weatherNumber(v) !== undefined,
            )
          )
        )
          throw Error('Invalid card. Use card_id for map or weather.');
        if (!signal.aborted) show({ ...card });
        return en ? 'The card has been shown to the user.' : '卡片已展示给用户。';
      }
      default:
        throw Error('Unknown tool');
    }
  };
}
