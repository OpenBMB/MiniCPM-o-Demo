import { amapCityAlias } from './amapAliases';
import { list, str, type Data } from './data';

// 同名地点的默认选择，以及高德无法识别的简称和旧称。
const cities: Record<string, string[]> = {
  '392350000': ['东京', '東京都', '東京', '东京都', 'Tokyo', 'Tokyo-to', 'Tokyo Metropolis'],
  '392140400': ['京都', 'Kyoto'],
  '392261900': ['大阪', 'Osaka'],
  '392032600': ['札幌', 'Sapporo'],
  '392102100': ['横滨', '横浜', 'Yokohama'],
  '392112900': ['名古屋', 'Nagoya'],
  '392030000': ['北海道', 'Hokkaido'],
  '410120000': ['首爾', '서울', '서울특별시', 'Seoul Special City', '首尔特别市'],
  '410130000': ['釜山', '부산', 'Busan'],
  '410010000': ['济州', '济州岛', 'Jeju'],
  '702000000': ['Singapore', '新加坡'],
  '764010000': ['Bangkok', 'Krung Thep Maha Nakhon'],
  '392450000': ['福岡', '福冈', 'Fukuoka'],
  '392020000': ['広島', '广岛', 'Hiroshima'],
  '764670000': ['普吉'],
  '704500000': ['胡志明', 'Ho Chi Minh', 'Saigon'],
  '704320000': ['岘港', 'Da Nang'],
  '784010100': ['迪拜', '杜拜', 'Dubai'],
  '356200000': ['New Delhi', '新德里'],
  '826011100': ['伦敦', 'London', 'Greater London'],
  '826019000': ['曼彻斯特', 'Manchester'],
  '826037400': ['爱丁堡', 'Edinburgh'],
  '250110600': ['巴黎', 'Paris'],
  '276130707': ['慕尼黑', 'Munich', 'München'],
  '276060101': ['法兰克福', 'Frankfurt', 'Frankfurt am Main'],
  '380120200': ['罗马', 'Rome', 'Roma'],
  '380030800': ['米兰', 'Milan', 'Milano'],
  '380050100': ['威尼斯', 'Venice', 'Venezia'],
  '380090100': ['佛罗伦萨', 'Florence', 'Firenze'],
  '724190100': ['马德里', 'Madrid'],
  '724050200': ['巴塞罗那', 'Barcelona'],
  '620111300': ['里斯本', 'Lisbon', 'Lisboa'],
  '528080700': ['阿姆斯特丹', 'Amsterdam'],
  '040090000': ['Vienna'],
  '203010000': ['Prague'],
  '208030400': ['哥本哈根', 'Copenhagen', 'København'],
  '752192500': ['斯德哥尔摩', 'Stockholm'],
  '036108000': ['悉尼', '雪梨', 'Sydney'],
  '036082700': ['墨尔本', 'Melbourne'],
  '036053400': ['布里斯班', 'Brisbane'],
  '124091800': ['多伦多', 'Toronto'],
  '124020414': ['温哥华', 'Vancouver'],
  '124144500': ['蒙特利尔', 'Montreal'],
  '840380000': ['纽约州', 'New York State'],
  '840384500': ['纽约', '纽约市', 'New York', 'New York City', 'NYC'],
  '840060300': ['洛杉矶', 'Los Angeles'],
  '840064800': ['旧金山', '三藩市', 'San Francisco'],
  '840271503': ['西雅图', 'Seattle'],
  '840080101': ['华盛顿特区', '华盛顿', 'Washington DC'],
  '840281203': ['波士顿', 'Boston'],
  '840220105': ['芝加哥', 'Chicago'],
  '840361904': ['拉斯维加斯', 'Las Vegas'],
  '840093001': ['迈阿密', 'Miami'],
  '840061605': ['圣迭戈', 'San Diego'],
  '840140503': ['火奴鲁鲁', '檀香山', 'Honolulu'],
  '484090000': ['Mexico City'],
  '076030300': ['里约热内卢', 'Rio de Janeiro'],
  '076030400': ['圣保罗', 'São Paulo'],
  '826000000': ['UK', 'Britain'],
  '840000000': ['US', 'USA'],
  '410000000': ['South Korea', 'Korea'],
  '036000000': ['澳洲'],
};

function normalize(name: string) {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f\s.,，’'_-]/g, '')
    .toLowerCase();
}

const preferred = new Map<string, string>();
for (const [code, names] of Object.entries(cities))
  for (const name of names) preferred.set(normalize(name), code);

type Query = (name: string, args: Data) => Promise<Data>;

async function districts(name: string, query: Query) {
  const fallback = preferred.get(normalize(name));
  try {
    const data = await query('maps_district', { keywords: name });
    const codes = list(data.districts)
      .map((d) => str(d.adcode))
      .filter((code) => /^\d{9}$/.test(code));
    // "Vienna" can return only US towns. Keep Austria as the default while
    // allowing an explicit country to override it.
    if (fallback && !codes.some((c) => c.startsWith(fallback.slice(0, 3)))) codes.push(fallback);
    return [...new Set(codes)];
  } catch (error) {
    // Some Web Service keys only support domestic search.
    if (error instanceof Error && error.name === 'AbortError') throw error;
    if (!fallback && !/[\u3400-\u9fff]/.test(name)) throw error;
  }
  return fallback ? [fallback] : [];
}

// The global endpoint accepts one name at a time. Split "London, Canada",
// "Canada London" and "加拿大伦敦" only when a full name does not match.
function parts(name: string) {
  const pair = name.split(/[,，]/).map((s) => s.trim());
  if (pair.length === 2) return pair;
  if (name.includes(' ')) {
    const words = name.split(/\s+/);
    const first = words.slice(0, -1).join(' ');
    return preferred.has(normalize(first))
      ? [first, words.at(-1)!]
      : [words[0], words.slice(1).join(' ')];
  }
  if (/^[\u3400-\u9fff]{4,}$/.test(name)) {
    const [first] = new Intl.Segmenter('zh', { granularity: 'word' }).segment(name);
    if (first.segment.length >= 2 && name.length - first.segment.length >= 2)
      return [first.segment, name.slice(first.segment.length)];
  }
  return [];
}

export async function amapCity(name: string, en: boolean, query: Query): Promise<string> {
  if (!name || /^\d+$/.test(name)) return name;
  const domestic = amapCityAlias(
    name.replace(/^(?:中国|China[, ]+)[，, ]*|[,，] *(?:China|中国)$/i, '') || name,
  );
  if (domestic !== name || name === '河南省') return domestic;
  const confirm = () =>
    new Error(
      en
        ? 'Confirm the city and country or use coordinates.'
        : '请确认城市和国家，或使用经纬度查询。',
    );
  let local = name.replace(/市$/, '') || name;
  const qualified = /[,，]/.test(name);
  let codes = qualified ? [] : await districts(local, query);
  if (!qualified && !codes.length && /(\s+city|[- ]shi)$/i.test(local)) {
    local = local.replace(/(\s+city|[- ]shi)$/i, '');
    codes = await districts(local, query);
  }
  if (!codes.length) {
    const [left, right] = parts(local);
    if (left && right) {
      const a = await districts(left, query);
      const b = await districts(right, query);
      const firstCountry = a.find((code) => code.endsWith('000000'));
      const country = firstCountry ?? b.find((code) => code.endsWith('000000'));
      if (country) {
        local = firstCountry ? right : left;
        codes = (firstCountry ? b : a).filter((code) => code.startsWith(country.slice(0, 3)));
        if (!codes.length) throw confirm();
      }
    }
  }
  const best = preferred.get(normalize(local));
  if (best && codes.includes(best)) return best;
  // Prefer a unique country/province over unrelated lower-level homonyms.
  const regions = codes.filter((code) => code.endsWith('0000'));
  if (regions.length === 1) return regions[0];
  if (codes.length === 1) return codes[0];
  if (qualified || codes.length || !/[\u3400-\u9fff]/.test(name)) throw confirm();
  return name;
}
