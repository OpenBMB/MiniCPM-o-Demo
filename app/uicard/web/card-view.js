// UI Card 的 10 种卡片渲染（hint / emoji / animation / score / weather / stat / list / choice / custom / map）。
//
// 卡片统一画成 480×480 的正方形（样式见 uicard.css），由页面整张等比缩放。
// 卡片对象来自模型的 show_card 参数或工具拼好的天气 / 地图卡，一律当不可信输入：未知 type 退回 JSON，文本全部转义。
// 数据字段与工具约定一致（见 uicard/server/tools/definitions.py），这里只改画法、不改字段。
// 地图卡在 sandbox iframe 里画：配置了高德 JS key 用高德 JS API，否则 Leaflet + 高德栅格瓦片。
//
// 地图卡使用高德栅格瓦片与本地 Leaflet vendor；高德栅格瓦片不需要 key。
// 高德瓦片使用 GCJ-02 坐标，因此需要把工具返回的 WGS-84 坐标换算成 GCJ-02 再绘制。

import { t } from '../../shared/core/i18n.js';
import { weatherArtwork } from './weather-art.js';
const TONES = new Set(['neutral', 'info', 'success', 'warning', 'danger', 'brand']);

// 本地 vendor（BSD-2，见 vendor/leaflet-1.9.4/LICENSE）。iframe 用 srcdoc，相对地址不可靠，按本模块地址拼绝对 URL。
const LEAFLET_CSS = new URL('./vendor/leaflet-1.9.4/leaflet.css', import.meta.url).href;
const LEAFLET_JS = new URL('./vendor/leaflet-1.9.4/leaflet.js', import.meta.url).href;
const AMAP_TILE_URL = 'https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}';
const MAP_BRAND = '#3b82f6';
const MAP_PADDING = 24;
const MAP_MARKER_LIMIT = 20;
const MAP_ROUTE_LIMIT = 3;
const MAP_PATH_LIMIT = 300;
const routeMode = (mode) => ({ driving: t('驾车'), walking: t('步行'), transit: t('公交'), cycling: t('骑行') })[mode];

const MAP_PIN_CSS = `.pin{width:25px;height:25px;border-radius:13px 13px 13px 3px;background:${MAP_BRAND};color:#fff;`
  + 'transform:rotate(-45deg);display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 2px 5px #0005}'
  + '.pin span{transform:rotate(45deg);font:700 11px sans-serif}';

/**
 * WGS-84 → GCJ-02, the inverse of the shift coords.py applies on the server.
 * AMap's JS tiles are GCJ-02, so plotting the tool's WGS-84 output unshifted
 * puts every pin a few hundred metres off.
 */
const WGS84_TO_GCJ02_JS = `function outOfChina(lat,lng){return lng<72.004||lng>137.8347||lat<0.8293||lat>55.8271}
function delta(lat,lng){const x=lng-105,y=lat-35,pi=Math.PI;
let dLat=-100+2*x+3*y+.2*y*y+.1*x*y+.2*Math.sqrt(Math.abs(x));
dLat+=(20*Math.sin(6*x*pi)+20*Math.sin(2*x*pi))*2/3;dLat+=(20*Math.sin(y*pi)+40*Math.sin(y*pi/3))*2/3;
dLat+=(160*Math.sin(y*pi/12)+320*Math.sin(y*pi/30))*2/3;
let dLng=300+x+2*y+.1*x*x+.1*x*y+.1*Math.sqrt(Math.abs(x));
dLng+=(20*Math.sin(6*x*pi)+20*Math.sin(2*x*pi))*2/3;dLng+=(20*Math.sin(x*pi)+40*Math.sin(x*pi/3))*2/3;
dLng+=(150*Math.sin(x*pi/12)+300*Math.sin(x*pi/30))*2/3;
const rad=lat/180*pi,magic=Math.sin(rad),ee=.00669342162296594323,a=6378245,m=1-ee*magic*magic;
return [dLat*180/((a*(1-ee))/(m*Math.sqrt(m))*pi),dLng*180/(a/Math.sqrt(m)*Math.cos(rad)*pi)]}
function gcj(p){if(outOfChina(p.latitude,p.longitude))return[p.longitude,p.latitude];
const d=delta(p.latitude,p.longitude);return[p.longitude+d[1],p.latitude+d[0]]}`;

/** AMap JS credentials from the defaults endpoint; null until the page loads them. */
let mapDisplayConfig = null;

/**
 * Hand the page's map credentials to the renderer.
 *
 * A module-level store rather than a renderCard argument: both demo pages call
 * renderCard from several places, and only the map card ever needs this.
 */
export function setMapDisplayConfig(config) {
  mapDisplayConfig = config && typeof config === 'object' ? config : null;
}

const WEATHER_KINDS = new Set(['sunny', 'clear', 'cloudy', 'overcast', 'light-rain', 'rain', 'heavy-rain', 'showers', 'thunder', 'snow', 'heavy-snow', 'sleet', 'fog', 'haze', 'wind', 'sand']);

/** Line icons (lucide outlines) for card heads; keyed by card type or hint tone. */
const ICONS = {
  info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><circle cx="12" cy="8" r=".6" fill="currentColor"/></svg>',
  success: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/></svg>',
  warning: '<svg viewBox="0 0 24 24"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4"/><circle cx="12" cy="17" r=".6" fill="currentColor"/></svg>',
  danger: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M15 9l-6 6M9 9l6 6"/></svg>',
  brand: '<svg viewBox="0 0 24 24"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/></svg>',
  score: '<svg viewBox="0 0 24 24"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3"/></svg>',
  stat: '<svg viewBox="0 0 24 24"><path d="M6 20V10M12 20V4M18 20V13"/></svg>',
  list: '<svg viewBox="0 0 24 24"><path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1" fill="currentColor"/><circle cx="3.5" cy="12" r="1" fill="currentColor"/><circle cx="3.5" cy="18" r="1" fill="currentColor"/></svg>',
  choice: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/></svg>',
  map: '<svg viewBox="0 0 24 24"><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M20 6L9 17l-5-5"/></svg>',
};

/**
 * 文字多到放不下时的兜底：单行的数值横向放不下先换行；整体还放不下再调小字号
 * （最低 0.7 倍，各处另有像素下限），字号到底还放不下才让主体内部滚动。
 * 卡片得已经在页面里、有尺寸时才能量；调用方在渲染后和区域大小变化时各叫一次，可重复调用。
 */
const TEXT_SCALE_MIN = 0.7;
const TEXT_SCALE_STEP = 0.05;
const scrollFadeBodies = new WeakSet();

/** 只在相应方向还有内容时渐隐；1px 容差兼容小数滚动位置。 */
function updateScrollFade(body) {
  const scrollable = body.matches('.scroll, .fit-scroll');
  const maxScroll = body.scrollHeight - body.clientHeight;
  const hasMoreBelow = scrollable && maxScroll - body.scrollTop > 1;
  body.classList.toggle('fade-top', scrollable && maxScroll > 1 && body.scrollTop > 1);
  body.classList.toggle('fade-bottom', hasMoreBelow);
  const hint = body.nextElementSibling;
  if (hint?.classList.contains('card-scroll-hint')) {
    // 保留提示所占的位置，避免滚到底隐藏时撑大主体、引起内容跳动。
    hint.classList.toggle('is-at-end', !hasMoreBelow);
  }
}

export function fitCardText(cardEl) {
  const body = cardEl?.querySelector?.('.card-body');
  if (!body || !cardEl.clientHeight) return;
  const previousTop = body.scrollTop;
  const previousMax = body.scrollHeight - body.clientHeight;
  const wasAtEnd = previousMax > 1 && previousMax - previousTop <= 1;
  let hint = cardEl.querySelector('.card-scroll-hint');
  // 先按完整可用高度测量，不能让提示自身把原本装得下的内容挤成可滚动。
  if (hint) hint.hidden = true;
  cardEl.style.removeProperty('--route-map-height');
  fitCardChrome(cardEl, body);
  fitCardBody(cardEl, body);
  fitRouteMapHeight(cardEl, body);
  const overflowing = body.matches('.scroll, .fit-scroll') && body.scrollHeight - body.clientHeight > 1;
  if (overflowing && !hint) {
    hint = document.createElement('div');
    hint.className = 'card-scroll-hint';
    body.after(hint);
  }
  if (hint) {
    hint.textContent = t('向下滚动查看更多 ↓');
    hint.hidden = !overflowing;
  }
  // 提示显示后主体高度会变化，按实际剩余空间保留五条和下一条的开头。
  fitListRowHeight(cardEl, body);
  body.scrollTop = wasAtEnd ? body.scrollHeight : previousTop;
  if (!scrollFadeBodies.has(body)) {
    body.addEventListener('scroll', () => updateScrollFade(body), { passive: true });
    scrollFadeBodies.add(body);
  }
  updateScrollFade(body);
}

/** 标题、状态或备注太长时一并滚动，给正文保留可读空间。 */
function fitCardChrome(cardEl, body) {
  const extended = cardEl.classList.contains('extended');
  const chrome = '.card-head, .map-frame, .routes, .card-foot';
  const fixed = [...(extended ? body : cardEl).children].filter(node => node.matches(chrome));
  const height = fixed.reduce((sum, node) => sum + node.offsetHeight, 0);
  const needsScroll = height > cardEl.clientHeight * 0.58 || fixed.some(node =>
    (node.matches('.card-head') && node.offsetHeight > 100) ||
    (node.matches('.card-foot') && node.offsetHeight > 80));
  // 只在模式切换时移动节点。反复 fit 不重新挂载 iframe，保留真实地图的状态。
  if (needsScroll === extended) return;
  cardEl.classList.toggle('extended', needsScroll);
  if (needsScroll) {
    for (const node of [...fixed].reverse()) if (!node.matches('.card-foot')) body.prepend(node);
    for (const node of fixed) if (node.matches('.card-foot')) body.append(node);
  } else {
    for (const node of fixed) {
      if (node.matches('.card-foot')) cardEl.append(node);
      else cardEl.insertBefore(node, body);
    }
  }
}

function fitCardBody(cardEl, body) {
  cardEl.style.removeProperty('--fs-scale');
  body.classList.remove('wrap', 'fit-scroll', 'roomy');
  if (fitRowDensity(cardEl, body)) return;
  // 单行文字只会溢出到自己的格子外（比如压到旁边一格），主体本身量不出来，得逐个看。
  const lines = [...body.querySelectorAll('.nowrap')];
  const spills = () => lines.some((line) => line.scrollWidth > line.clientWidth + 1);
  const overflows = () =>
    body.scrollHeight > body.clientHeight + 1 || body.scrollWidth > body.clientWidth + 1 || spills();
  if (spills()) body.classList.add('wrap');
  // 渲染时就定好要滚动的主体（清单、多项数据等）不缩字号。
  if (body.classList.contains('scroll')) return;
  if (!overflows()) {
    // 内容少、整体居中时把行距放宽一点；放宽后装不下就保持原样。地图下的地点紧跟地图，不铺开。
    if (cardEl.classList.contains('card-map')) return;
    body.classList.add('roomy');
    if (overflows()) body.classList.remove('roomy');
    return;
  }
  body.classList.add('wrap');
  for (let scale = 1; scale >= TEXT_SCALE_MIN - 1e-6; scale -= TEXT_SCALE_STEP) {
    cardEl.style.setProperty('--fs-scale', scale.toFixed(2));
    if (!overflows()) return;
  }
  body.classList.add('fit-scroll');
}

/** 清单和地图先收紧留白；不靠缩小文字或截断字段换取密度。 */
function fitRowDensity(cardEl, body) {
  if (!cardEl.matches('.card-list, .card-map')) return false;
  const rows = body.querySelector(':scope > .rows');
  if (!rows) return false;
  const count = rows.children.length;
  const fillsRemainingSpace = cardEl.matches('.card-list');
  const fill = fillsRemainingSpace && !cardEl.classList.contains('extended') &&
    count > 0 && count <= 5 && body.children.length === 1;
  body.classList.toggle('rows-fill', fill);
  cardEl.style.removeProperty('--row-min-height');
  const route = cardEl.matches('.card-map') && cardEl.querySelector('.routes');
  const densities = route ? ['tight'] : cardEl.matches('.card-list') && count <= 3
    ? ['comfortable', 'compact', 'tight'] : ['compact', 'tight'];
  for (const density of densities) {
    cardEl.dataset.rowDensity = density;
    if (body.scrollHeight <= body.clientHeight + 1 && body.scrollWidth <= body.clientWidth + 1) break;
  }
  fitListRowHeight(cardEl, body);
  if (body.scrollHeight > body.clientHeight + 1 || body.scrollWidth > body.clientWidth + 1) {
    body.classList.add('wrap', 'fit-scroll');
  }
  return true;
}

/** 起终点使用自然高度；把所有剩余空间交给地图，保持端点贴底。 */
function fitRouteMapHeight(cardEl, body) {
  if (!cardEl.matches('.card-map:not(.extended)') || !cardEl.querySelector(':scope > .routes')) return;
  const frame = cardEl.querySelector(':scope > .map-frame');
  const rows = body.querySelector(':scope > .rows');
  if (!frame || !rows || !rows.children.length || body.children.length !== 1) return;
  const spare = body.clientHeight - rows.offsetHeight;
  if (spare > 0) cardEl.style.setProperty('--route-map-height', `${frame.offsetHeight + spare}px`);
}

function fitListRowHeight(cardEl, body) {
  if (!cardEl.matches('.card-list')) return;
  const rows = body.querySelector(':scope > .rows');
  if (!rows || rows.children.length <= 5) return;
  const gap = parseFloat(getComputedStyle(rows).rowGap) || 0;
  cardEl.style.setProperty('--row-min-height', `${Math.max(0, (body.clientHeight - gap * 5) / 5.25)}px`);
}

/** 电脑版用左右排版的卡片类型：左边彩色主信息（或地图），右边要点 / 选项 / 地点列表。 */
const WIDE_TYPES = new Set(['list', 'choice', 'stat', 'custom', 'map', 'weather']);

/** 这张卡在电脑版是不是画成左右排版的宽卡（760×440）。 */
export function isWideCard(card) {
  return Boolean(card && typeof card === 'object' && WIDE_TYPES.has(String(card.type || '').toLowerCase()));
}

/**
 * 画一张卡片。wide 为真（电脑版）时，清单、选项、数据、自定义、地图、天气卡画成左右排版的宽卡；
 * tall 为真（手机版）时同样的内容画成上下排版的竖卡（彩色主信息 / 地图在上，要点列表在下，
 * 样式只在 .tall-card 里，和电脑版互不影响）；其余类型仍是 480 的正方形。
 */
export function renderCard(card, { wide = false, tall = false } = {}) {
  if (!card || typeof card !== 'object') return '';
  const type = String(card.type || '').toLowerCase();
  const tone = TONES.has(card.tone) ? card.tone : 'neutral';
  if ((wide || tall) && WIDE_TYPES.has(type)) return renderWide(type, card, tone, tall);
  const body = renderBody(type, card);
  const kind = type === 'weather' ? weatherKind(card) : '';
  const wet = ['light-rain', 'rain', 'heavy-rain', 'showers', 'thunder'].includes(kind);
  const snowy = ['snow', 'heavy-snow', 'sleet'].includes(kind);
  const sky = kind ? ` sky-${kind}${wet ? ' wet' : ''}${snowy ? ' snowy' : ''}` : '';
  const weatherData = kind ? ` data-kind="${kind}"` : '';
  return `<article class="card card-${escapeAttr(type || 'unknown')} tone-${tone}${sky}"${weatherData}>${body}</article>`;
}

function renderBody(type, card) {
  switch (type) {
    case 'hint': return renderHint(card);
    case 'emoji': return renderEmoji(card);
    case 'animation': return renderAnimation(card);
    case 'score': return renderScore(card);
    case 'weather': return renderWeather(card);
    case 'stat': return renderStat(card);
    case 'list': return renderList(card);
    case 'choice': return renderChoice(card);
    case 'custom': return renderCustom(card);
    case 'map': return renderMap(card);
    default: return `<div class="card-body scroll"><pre class="card-raw">${escapeHtml(stringify(card))}</pre></div>`;
  }
}

/**
 * 工具定义只规定了 type，各卡片里的字段名没有约束，模型常借用别的卡片或常见的写法
 * （比如数据卡的说明写成 list 的 subtitle）。每个字段按别名依次找，先到先用；
 * 示例里的正式名字排第一，写对的卡片显示不变。
 */
const FIELDS = {
  title: ['title', 'heading', 'name'],
  body: ['body', 'content', 'text', 'message', 'desc', 'description', 'detail', 'subtitle', 'note'],
  emoji: ['emoji', 'icon', 'glyph', 'symbol'],
  caption: ['caption', 'text', 'title', 'label', 'message', 'desc', 'description', 'body', 'content', 'heading'],
  animation: ['name', 'animation', 'style', 'kind', 'variant'],
  scoreTitle: ['title', 'heading', 'league', 'competition', 'match', 'name'],
  status: ['status', 'time', 'minute', 'period', 'state'],
  note: ['note', 'desc', 'description', 'summary', 'comment', 'detail'],
  teamName: ['name', 'team', 'title', 'label'],
  teamScore: ['score', 'goals', 'points', 'value'],
  city: ['city', 'location', 'place', 'name', 'title'],
  condition: ['condition', 'weather', 'kind', 'icon'],
  temp: ['temp', 'temperature', 'current', 'now'],
  weatherDesc: ['desc', 'description', 'text', 'summary', 'weather'],
  high: ['high', 'max', 'temp_max', 'tempMax', 'high_temp'],
  low: ['low', 'min', 'temp_min', 'tempMin', 'low_temp'],
  wind: ['wind', 'wind_desc', 'windDirection', 'wind_direction'],
  statItems: ['items', 'stats', 'metrics', 'data', 'rows', 'values'],
  statLabel: ['label', 'name', 'title', 'key'],
  statValue: ['value', 'subtitle', 'desc', 'description', 'text', 'detail', 'note', 'content'],
  rows: ['rows', 'items', 'list', 'entries', 'data'],
  rowTitle: ['title', 'label', 'name', 'text', 'content'],
  rowSub: ['subtitle', 'desc', 'description', 'detail', 'note', 'time', 'sub', 'info'],
  rowTrailing: ['trailing', 'value', 'badge', 'tag', 'extra', 'right', 'status'],
  prompt: ['prompt', 'title', 'question', 'label'],
  options: ['options', 'choices', 'items', 'rows'],
  optionLabel: ['label', 'title', 'name', 'text'],
  optionHint: ['hint', 'subtitle', 'desc', 'description', 'detail', 'note', 'value'],
  selected: ['selected', 'checked', 'active', 'recommended'],
  lines: ['lines', 'items', 'rows', 'list', 'body', 'content', 'text'],
  lineText: ['text', 'content', 'title', 'label', 'value'],
};

/** 按别名取第一个有内容的文字；数组项直接是字符串或数字时，它本身就是主文字（primary）。 */
function pick(source, keys, primary = false) {
  if (typeof source === 'string' || typeof source === 'number') return primary ? source : '';
  if (!source || typeof source !== 'object') return '';
  for (const key of keys) {
    const value = source[key];
    if (typeof value === 'number' || (typeof value === 'string' && value.trim())) return value;
  }
  return '';
}

/** 按别名取第一个列表；写成一整段字符串的当作只有一项。 */
function pickList(source, keys) {
  for (const key of keys) {
    const value = source?.[key];
    if (Array.isArray(value)) return value;
    if (typeof value === 'string' && value.trim()) return [value];
  }
  return [];
}

/** 取数字；字段没有时是 NaN，不能当成 0（实时天气不带最高 / 最低气温）。 */
function pickNumber(source, keys) {
  const value = pick(source, keys);
  return value === '' ? NaN : Number(value);
}

function pickFlag(source, keys) {
  return Boolean(source && typeof source === 'object' && keys.some((key) => source[key] === true));
}

// 与取值别名共用字段表。没有约束在工具 schema 中的其他合法字段不能静默丢弃。
const CARD_TEXT_FIELDS = {
  hint: [...FIELDS.title, ...FIELDS.body],
  emoji: [...FIELDS.emoji, ...FIELDS.caption],
  animation: [...FIELDS.animation, ...FIELDS.caption],
  score: [...FIELDS.scoreTitle, ...FIELDS.status, ...FIELDS.note, 'home_score', 'away_score', 'homeScore', 'awayScore'],
  stat: FIELDS.title,
  list: FIELDS.title,
  choice: [...FIELDS.prompt, ...FIELDS.title],
  custom: [...FIELDS.title, ...FIELDS.emoji],
  map: [...FIELDS.title, 'provider'],
};
const CARD_LIST_FIELDS = {
  stat: [{ keys: FIELDS.statItems, fields: [...FIELDS.statLabel, ...FIELDS.statValue] }],
  list: [{ keys: FIELDS.rows, fields: [...FIELDS.rowTitle, ...FIELDS.rowSub, ...FIELDS.rowTrailing] }],
  choice: [{ keys: FIELDS.options, fields: [...FIELDS.optionLabel, ...FIELDS.optionHint, ...FIELDS.selected] }],
  custom: [{ keys: FIELDS.lines, fields: FIELDS.lineText }],
  map: [
    { keys: ['markers'], fields: ['id', 'name', 'address', 'latitude', 'longitude', 'distanceMeters'] },
    { keys: ['routes'], fields: ['mode', 'distanceMeters', 'durationSeconds', 'path'], structured: ['path'] },
  ],
};
const SCORE_TEAMS = ['home', 'away', 'home_team', 'away_team', 'homeTeam', 'awayTeam'];

function extraFields(source, scalarKeys, structured = [], booleanKeys = []) {
  const allowed = new Set(scalarKeys), containers = new Set(structured), flags = new Set(booleanKeys);
  return Object.fromEntries(Object.entries(source).filter(([key, value]) => {
    if (containers.has(key)) return false;
    if (!allowed.has(key)) return true;
    // 文本字段收到合法 JSON 对象、数组或布尔值时，也保留原值供阅读。
    return value != null && typeof value !== 'string' && typeof value !== 'number' &&
      !(typeof value === 'boolean' && flags.has(key));
  }));
}

function cardBody(card, type, content, scroll = false, consumed = []) {
  const lists = CARD_LIST_FIELDS[type] || [];
  const teams = type === 'score' ? SCORE_TEAMS : [];
  const extra = extraFields(card, ['type', 'tone', ...(CARD_TEXT_FIELDS[type] || []), ...consumed], [
    ...lists.flatMap(spec => spec.keys), ...teams,
  ]);
  for (const spec of lists) for (const key of spec.keys) {
    const value = card[key];
    if (value == null || typeof value === 'string') continue;
    if (!Array.isArray(value)) { extra[key] = value; continue; }
    const unknown = value.flatMap((item, index) => {
      if (typeof item === 'string' || typeof item === 'number' || item == null) return [];
      const fields = typeof item === 'object' && !Array.isArray(item)
        ? extraFields(item, spec.fields, spec.structured, type === 'choice' ? FIELDS.selected : []) : item;
      return (typeof fields !== 'object' || Object.keys(fields).length) ? [{ item: index + 1, fields }] : [];
    });
    if (unknown.length) extra[key] = unknown;
  }
  for (const key of teams) {
    const team = card[key];
    if (team == null || typeof team === 'string' || typeof team === 'number') continue;
    const fields = typeof team === 'object' && !Array.isArray(team)
      ? extraFields(team, [...FIELDS.teamName, ...FIELDS.teamScore]) : team;
    if (typeof fields !== 'object' || Object.keys(fields).length) extra[key] = fields;
  }
  // 正常的纯动画、空列表或只有标题的卡片无需显示协议元数据。
  const raw = Object.keys(extra).length
    ? `<pre class="fallback-fields">${escapeHtml(stringify(extra))}</pre>` : '';
  return `<div class="card-body${scroll ? ' scroll' : ''}">${content}${raw}</div>`;
}

/** Card head: tone-coloured icon, title (two lines at most), optional pill on the right. */
function head(icon, titleText, pill = '') {
  return `<header class="card-head">
      <span class="card-icon">${icon}</span>
      ${titleText !== '' && titleText != null ? `<h3 class="card-title">${escapeHtml(titleText)}</h3>` : '<span class="card-title"></span>'}
      ${pill}
    </header>`;
}

function pill(text, extra = '') {
  return text ? `<span class="pill${extra ? ` ${extra}` : ''}">${text}</span>` : '';
}

function renderHint(card) {
  const tone = TONES.has(card.tone) ? card.tone : 'neutral';
  const title = pick(card, FIELDS.title);
  const body = pick(card, FIELDS.body);
  return cardBody(card, 'hint', `<div class="hint">
        <span class="hint-icon">${ICONS[tone] || ICONS.info}</span>
        ${title !== '' ? `<h3 class="card-title">${escapeHtml(title)}</h3>` : ''}
        ${body !== '' ? `<p>${escapeHtml(body)}</p>` : ''}
      </div>`);
}

function renderEmoji(card) {
  const caption = pick(card, FIELDS.caption);
  return cardBody(card, 'emoji', `<div class="emoji">
        <div class="emoji-glyph">${escapeHtml(pick(card, FIELDS.emoji))}</div>
        ${caption !== '' ? `<p>${escapeHtml(caption)}</p>` : ''}
      </div>`);
}

const ANIMATIONS = {
  pulse: '<span class="pulse-ring"></span><span class="pulse-ring"></span><span class="pulse-ring"></span><span class="pulse-core"></span>',
  wave: '<div class="wave"><span></span><span></span><span></span><span></span><span></span></div>',
  spinner: '<div class="spinner"></div>',
  success: `<div class="success">${ICONS.check}</div>`,
  thinking: '<div class="dots"><span></span><span></span><span></span></div>',
};

function renderAnimation(card) {
  const name = String(pick(card, FIELDS.animation) || 'pulse').toLowerCase();
  const stage = ANIMATIONS[name] || ANIMATIONS.pulse;
  const caption = pick(card, FIELDS.caption);
  return cardBody(card, 'animation', `<div class="anim anim-${escapeAttr(name)}">
        <div class="anim-stage">${stage}</div>
        ${caption !== '' ? `<p>${escapeHtml(caption)}</p>` : ''}
      </div>`);
}

// 国家 / 地区名 → 国旗表情。名字表由浏览器自带的中英文地区名生成，再补上常见的别称和英格兰这类足球常见的地区。
const flagOf = (code) => String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
const subdivisionFlag = (tag) =>
  String.fromCodePoint(0x1f3f4, ...[...tag].map((c) => 0xe0000 + c.charCodeAt(0)), 0xe007f);
const FLAG_ALIASES = {
  香港: 'HK', 中国香港: 'HK', 澳门: 'MO', 中国澳门: 'MO', 中国台北: 'TW', 中华台北: 'TW', 南韩: 'KR', 北韩: 'KP',
  俄国: 'RU', 捷克共和国: 'CZ', 土耳其: 'TR', 科特迪瓦: 'CI', usa: 'US', us: 'US', america: 'US',
  'united states of america': 'US', uk: 'GB', 'great britain': 'GB', korea: 'KR', 'korea republic': 'KR',
  'republic of korea': 'KR', 'korea dpr': 'KP', russia: 'RU', 'czech republic': 'CZ', holland: 'NL',
  'ivory coast': 'CI', turkey: 'TR', 'chinese taipei': 'TW', myanmar: 'MM',
};
const SUBDIVISION_FLAGS = {
  英格兰: 'gbeng', 苏格兰: 'gbsct', 威尔士: 'gbwls', england: 'gbeng', scotland: 'gbsct', wales: 'gbwls',
};
const RETIRED_CODES = new Set(
  'AN BU CS DD DY FX HV NH RH SU TP UK VD YD YU ZR'.split(' '),
);
let flagNames = null;
function flagTable() {
  if (flagNames) return flagNames;
  flagNames = new Map();
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const names = ['zh-Hans', 'zh-Hant', 'en', 'it'].map((lang) => {
    try {
      return new Intl.DisplayNames([lang], { type: 'region' });
    } catch {
      return null;
    }
  });
  for (const a of letters)
    for (const b of letters) {
      const code = a + b;
      // Q*、X*（科索沃除外）、ZZ、EZ 是保留或统计用的代码，没有国旗；停用的旧代码会和现用的抢同一个名字。
      if (a === 'Q' || (a === 'X' && code !== 'XK') || code === 'ZZ' || code === 'EZ') continue;
      if (RETIRED_CODES.has(code)) continue;
      for (const display of names) {
        const name = display?.of(code);
        if (name && name !== code) flagNames.set(name.toLowerCase(), flagOf(code));
      }
    }
  for (const [name, code] of Object.entries(FLAG_ALIASES)) flagNames.set(name, flagOf(code));
  for (const [name, tag] of Object.entries(SUBDIVISION_FLAGS)) flagNames.set(name, subdivisionFlag(tag));
  return flagNames;
}
// Windows 上的浏览器不画国旗表情，只会显示「CN」这样两个字母；画不出彩色国旗时整张卡都不用国旗。
let flagsDrawable = null;
function canDrawFlags() {
  if (flagsDrawable !== null) return flagsDrawable;
  flagsDrawable = false;
  try {
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    ctx.canvas.width = ctx.canvas.height = 32;
    ctx.font = '24px "Apple Color Emoji", "Noto Color Emoji", "Segoe UI Emoji", sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillText(flagOf('CN'), 0, 0);
    const data = ctx.getImageData(0, 0, 32, 32).data;
    for (let i = 0; i < data.length; i += 4)
      if (data[i + 3] && (Math.abs(data[i] - data[i + 1]) > 30 || Math.abs(data[i + 1] - data[i + 2]) > 30))
        return (flagsDrawable = true);
  } catch {
    /* 量不了就当画不出 */
  }
  return flagsDrawable;
}
/** 队名对应的国旗；「中国男足」「巴西国家队」「Japan women」这类去掉后缀再查，查不到返回空。 */
function teamFlag(name) {
  const text = name.trim().toLowerCase();
  if (!text) return '';
  const table = flagTable();
  const bare = text
    .replace(/(国家队|代表队|国奥队|奥运队|男足|女足|男篮|女篮|男排|女排|男子|女子|u-?\d+|队)+$/, '')
    .replace(/\s+(national\s+team|men|women|u-?\d+|team)+$/, '')
    .trim();
  return table.get(text) || table.get(bare) || '';
}

/** 一方球队：正式写法是 {name, score} 对象；也接受直接写队名、比分另放在 home_score 这类字段里。 */
function scoreTeam(card, side) {
  const raw = card[side] ?? card[`${side}_team`] ?? card[`${side}Team`];
  const score = pick(raw, FIELDS.teamScore);
  return {
    name: String(pick(raw, FIELDS.teamName, true)),
    score: score !== '' ? score : pick(card, [`${side}_score`, `${side}Score`]),
  };
}

function renderScore(card) {
  const homeTeam = scoreTeam(card, 'home');
  const awayTeam = scoreTeam(card, 'away');
  const home = homeTeam.score === '' ? NaN : Number(homeTeam.score);
  const away = awayTeam.score === '' ? NaN : Number(awayTeam.score);
  const mark = (mine, theirs) =>
    !Number.isFinite(mine) || !Number.isFinite(theirs) || mine === theirs ? '' : mine > theirs ? ' lead' : ' trail';
  // 两边都有国旗才换成国旗，只有一边有就都照旧写队名的第一个字，免得两边不对称。
  const flags = [teamFlag(homeTeam.name), teamFlag(awayTeam.name)];
  const useFlags = flags.every(Boolean) && canDrawFlags();
  const badge = (team, flag) =>
    useFlags
      ? `<span class="team-badge flag">${flag}</span>`
      : `<span class="team-badge">${escapeHtml(team.name.slice(0, 1))}</span>`;
  const side = (team, label, extra, flag) => `<div class="team${extra}">
      ${badge(team, flag)}
      <span class="team-name">${escapeHtml(team.name)}</span>
      <span class="team-score">${escapeHtml(team.score)}</span>
      <span class="team-side">${label}</span>
    </div>`;
  const statusText = pick(card, FIELDS.status);
  const note = pick(card, FIELDS.note);
  const status = statusText !== '' ? pill(escapeHtml(statusText), 'live') : '';
  return `${head(ICONS.score, pick(card, FIELDS.scoreTitle), status)}
    ${cardBody(card, 'score', `<div class="score">
        ${side(homeTeam, t('主场'), mark(home, away), flags[0])}
        <span class="score-vs"></span>
        ${side(awayTeam, t('客场'), mark(away, home), flags[1])}
      </div>`)}
    ${note !== '' ? `<footer class="card-foot">${ICONS.brand}<span class="foot-text">${escapeHtml(note)}</span></footer>` : ''}`;
}

/** ℃ / ℉ 这两个合体字不少字体没有，拆成 °C / °F 显示。 */
function weatherKind(card) {
  const kind = String(pick(card, FIELDS.condition)).toLowerCase();
  return WEATHER_KINDS.has(kind) ? kind : 'overcast';
}

const WEATHER_METRIC_ICONS = {
  humidity: '<path d="M12 3C9 7 5 11 5 15a7 7 0 0 0 14 0c0-4-4-8-7-12Z"/><path d="M8 15a4 4 0 0 0 4 4"/>',
  wind: '<path d="M3 8h12a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h5a3 3 0 1 1-3 3"/>',
  direction: '<path d="m5 19 5-10 9-4-4 9-10 5Z"/><path d="m10 9 5 5"/>',
};
function weatherMetric(icon, label, value) {
  return `<div class="metric"><svg viewBox="0 0 24 24" aria-hidden="true">${WEATHER_METRIC_ICONS[icon]}</svg><div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div></div>`;
}
function renderWeather(card) {
  const high = pickNumber(card, FIELDS.high);
  const low = pickNumber(card, FIELDS.low);
  const temp = pickNumber(card, FIELDS.temp);
  const hasRange = Number.isFinite(high) && Number.isFinite(low);
  const degree = (value) => `<span class="number">${Number.isFinite(value) ? escapeHtml(value) : '—'}<span>°</span></span>`;
  const temperature = hasRange
    ? `<div class="high">${degree(high)}<span class="period">${t('最高')}</span></div><span class="range-separator" aria-hidden="true">/</span><div class="low">${degree(low)}<span class="period">${t('最低')}</span></div>`
    : degree(temp);
  const wind = pick(card, FIELDS.wind);
  const metrics = [];
  if (!hasRange && card.humidity != null && String(card.humidity).trim()) metrics.push(weatherMetric('humidity', t('湿度'), card.humidity));
  if (hasRange && card.windDirection) metrics.push(weatherMetric('direction', t('风向'), card.windDirection));
  if (hasRange && card.windPower) metrics.push(weatherMetric('wind', t('风力'), card.windPower));
  else if (wind) metrics.push(weatherMetric('wind', card.windDirection || t('风'), card.windPower || wind));
  const desc = pick(card, FIELDS.weatherDesc) || pick(card, FIELDS.condition);
  const date = card.dateLabel || card.date || '';
  return `${weatherArtwork(weatherKind(card))}<header class="city"><h2>${escapeHtml(pick(card, FIELDS.city))}</h2><p>${date ? `${escapeHtml(date)}<span class="dot" aria-hidden="true"></span>` : ''}${escapeHtml(desc)}</p></header>
    <div class="temperature${hasRange ? ' temperature-range' : ''}">${temperature}</div>
    ${metrics.length ? `<dl class="details${metrics.length === 1 ? ' single' : ''}">${metrics.join('')}</dl>` : ''}`;
}

// 数值字号是给短数字准备的；整句说明（多由 subtitle 之类兜底而来）超过这个宽度就改用正文大小、自然换行。
// 宽度按半角字符算，一个汉字算 2。
const STAT_LONG_VALUE = 14;

function textWidth(text) {
  let width = 0;
  for (const char of String(text)) width += char.charCodeAt(0) > 0x2e7f ? 2 : 1;
  return width;
}

function renderStat(card) {
  const items = pickList(card, FIELDS.statItems);
  const cells = items.map((item) => {
    const value = pick(item, FIELDS.statValue, true);
    const style = textWidth(value) > STAT_LONG_VALUE ? 'long' : 'nowrap';
    return `<div class="stat">
      <span class="stat-label">${escapeHtml(pick(item, FIELDS.statLabel))}</span>
      <strong class="stat-value ${style}">${escapeHtml(value)}</strong>
    </div>`;
  }).join('');
  // 1 个大数；2 个左右；3 或 6 个三列；其余两列。
  const columns = items.length === 1 ? 1 : items.length === 2 ? 2 : items.length % 3 === 0 ? 3 : 2;
  const narrative = items.some(item => String(pick(item, FIELDS.statValue, true)).length > 45);
  return `${head(ICONS.stat, pick(card, FIELDS.title), items.length > 1 ? pill(t('{n} 项', { n: items.length })) : '')}
    ${cardBody(card, 'stat', `<div class="stats cols-${columns}${narrative ? ' narrative-stats' : ''}">${cells}</div>`, items.length > 6)}`;
}

function renderList(card) {
  const rows = pickList(card, FIELDS.rows);
  const items = rows.map((row, index) => {
    const sub = pick(row, FIELDS.rowSub);
    const trailing = pick(row, FIELDS.rowTrailing);
    return `<li class="row">
      <span class="row-index">${index + 1}</span>
      <div class="row-main">
        <span class="row-title">${escapeHtml(pick(row, FIELDS.rowTitle, true))}</span>
        ${sub !== '' ? `<span class="row-sub">${escapeHtml(sub)}</span>` : ''}
      </div>
      ${trailing !== '' ? pill(escapeHtml(trailing)) : ''}
    </li>`;
  }).join('');
  return `${head(ICONS.list, pick(card, FIELDS.title), pill(t('{n} 项', { n: rows.length })))}
    ${cardBody(card, 'list', `<ul class="rows">${items}</ul>`, rows.length > 5)}`;
}

function renderChoice(card) {
  const options = pickList(card, FIELDS.options);
  const items = options.map((option) => {
    const selected = pickFlag(option, FIELDS.selected);
    const hint = pick(option, FIELDS.optionHint);
    return `<li class="option${selected ? ' selected' : ''}">
      <span class="radio">${selected ? ICONS.check : ''}</span>
      <div class="row-main">
        <span class="row-title">${escapeHtml(pick(option, FIELDS.optionLabel, true))}</span>
        ${hint !== '' ? `<span class="row-sub">${escapeHtml(hint)}</span>` : ''}
      </div>
    </li>`;
  }).join('');
  return `${head(ICONS.choice, pick(card, [...FIELDS.prompt, ...FIELDS.title]))}
    ${cardBody(card, 'choice', `<ul class="options">${items}</ul>`, options.length > 4)}`;
}

function renderCustom(card) {
  const list = pickList(card, FIELDS.lines);
  const lines = list.map((line) => `<li>${escapeHtml(pick(line, FIELDS.lineText, true))}</li>`).join('');
  const emoji = pick(card, FIELDS.emoji);
  const icon = emoji !== '' ? `<span class="icon-emoji">${escapeHtml(emoji)}</span>` : ICONS.brand;
  return `${head(icon, pick(card, FIELDS.title))}
    ${cardBody(card, 'custom', `<ul class="lines${list.length === 1 ? ' single' : ''}">${lines}</ul>`, list.length > 6)}`;
}

/**
 * Map cards draw a real tile map inside a sandboxed iframe, with the marker
 * list kept underneath so the raw map_search data stays inspectable.
 *
 * Two backends: AMap JS when the deployment configured a JS-API key (correct
 * labels and coverage in China), Leaflet + AMap raster tiles otherwise so the card
 * still works with no configuration at all. The tool returns WGS-84, which both
 * backends shift to GCJ-02 inside the frame, mirroring coords.py on the server.
 */
function renderMap(card) {
  const data = cleanMapData(card);
  const hasGeometry = data.markers.length > 0 || data.routes.length > 0;
  const amap = amapDisplayConfig();
  const useAmap = String(card.provider || '').toLowerCase() === 'amap' && Boolean(amap);
  const frame = hasGeometry
    ? `<iframe class="map-frame" title="${escapeHtml(pick(card, FIELDS.title) || t('地图'))}"
        referrerpolicy="no-referrer" loading="lazy"
        srcdoc="${escapeHtml(useAmap ? amapFrameHtml(data, amap) : leafletFrameHtml(data))}"></iframe>`
    : `<div class="map-frame map-empty">${t('暂无有效坐标')}</div>`;
  const markers = data.markers.map((marker, index) => `<li class="row">
      <span class="row-pin">${index + 1}</span>
      <div class="row-main">
        <span class="row-title">${escapeHtml(marker.name)}</span>
        ${marker.address ? `<span class="row-sub">${escapeHtml(marker.address)}</span>` : ''}
      </div>
      ${Number.isFinite(marker.distanceMeters) ? pill(formatDistance(marker.distanceMeters)) : ''}
    </li>`).join('');
  const routes = asArray(card.routes).map((route, index) => pill(
    `${escapeHtml(routeMode(route?.mode) || route?.mode)} · ${formatDistance(route?.distanceMeters)} · ${formatDuration(route?.durationSeconds)}`,
    index === 0 ? 'main' : '',
  )).join('');
  const source = useAmap ? t('高德地图') : card.provider === 'amap' ? t('高德数据 · 高德底图') : t('高德底图');
  return `${head(ICONS.map, pick(card, FIELDS.title), pill(escapeHtml(source)))}
    ${frame}
    ${routes ? `<div class="routes">${routes}</div>` : ''}
    ${cardBody(card, 'map', `<ul class="rows">${markers}</ul>`, data.markers.length > 5)}`;
}

/** Drop unusable points and cap the geometry an untrusted card can push. */
function cleanMapData(card) {
  const markers = asArray(card.markers).filter(isCoordinate).slice(0, MAP_MARKER_LIMIT);
  const routes = asArray(card.routes)
    .map((route) => ({
      mode: String(route?.mode || ''),
      path: asArray(route?.path).filter(isCoordinate).slice(0, MAP_PATH_LIMIT),
    }))
    .filter((route) => route.path.length >= 2)
    .slice(0, MAP_ROUTE_LIMIT);
  return { markers, routes };
}

function isCoordinate(point) {
  return Number.isFinite(point?.latitude) && Number.isFinite(point?.longitude)
    && point.latitude >= -90 && point.latitude <= 90
    && point.longitude >= -180 && point.longitude <= 180;
}

/**
 * Normalise the AMap JS credentials the defaults endpoint sent, or null.
 *
 * A bare key is rejected: AMap JS 2.0 refuses requests that carry neither the
 * security code nor a proxy host, and failing over to the Leaflet path beats a blank frame.
 */
function amapDisplayConfig() {
  const apiKey = String(mapDisplayConfig?.amap_js_api_key || '').trim();
  if (!apiKey) return null;
  const securityCode = String(mapDisplayConfig?.amap_js_security_code || '').trim();
  const serviceHost = String(mapDisplayConfig?.amap_js_service_host || '').trim();
  if (!securityCode && !serviceHost) return null;
  return { apiKey, securityCode, serviceHost };
}

/** Inline JSON for a <script> body: only `<` can break out of it. */
function inlineJson(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

function leafletFrameHtml(data) {
  return `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="${LEAFLET_CSS}"><style>
html,body,#map{width:100%;height:100%;margin:0;background:#ececea}
.leaflet-control-attribution{font:9px sans-serif!important}
${MAP_PIN_CSS}</style></head><body><div id="map"></div>
<script src="${LEAFLET_JS}"></script><script>
const data=${inlineJson(data)};
${WGS84_TO_GCJ02_JS}
const ll=p=>{const g=gcj(p);return [g[1],g[0]];};
const all=[...data.markers,...data.routes.flatMap(r=>r.path)];
const first=all[0]||{latitude:39.9042,longitude:116.4074};
const map=L.map('map').setView(ll(first),13);
L.tileLayer(${inlineJson(AMAP_TILE_URL)},{subdomains:'1234',maxZoom:18,attribution:'&copy; ${t('高德地图')}'}).addTo(map);
data.routes.forEach((r,i)=>L.polyline(r.path.map(ll),{color:i?'#9aa0a6':'${MAP_BRAND}',weight:i?4:6,opacity:i?.55:.9}).addTo(map));
data.markers.forEach((m,i)=>{const icon=L.divIcon({className:'',html:'<div class="pin"><span>'+(i+1)+'</span></div>',iconSize:[29,29],iconAnchor:[8,27]});
L.marker(ll(m),{icon}).addTo(map).bindPopup('<b>'+esc(m.name||${inlineJson(t('地点'))})+'</b>'+(m.address?'<br>'+esc(m.address):''));});
if(all.length>1)map.fitBounds(L.latLngBounds(all.map(ll)),{padding:[${MAP_PADDING},${MAP_PADDING}],maxZoom:16});
function esc(v){return String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
</script></body></html>`;
}

function amapFrameHtml(data, config) {
  const security = config.serviceHost
    ? { serviceHost: config.serviceHost }
    : { securityJsCode: config.securityCode };
  return `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body,#map{width:100%;height:100%;margin:0;background:#ececea}
${MAP_PIN_CSS}</style>
<script>window._AMapSecurityConfig=${inlineJson(security)};</script>
<script src="https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(config.apiKey)}"></script>
</head><body><div id="map"></div><script>
const data=${inlineJson(data)};
${WGS84_TO_GCJ02_JS}
const all=[...data.markers,...data.routes.flatMap(r=>r.path)];
const first=all[0]||{latitude:39.9042,longitude:116.4074};
const map=new AMap.Map('map',{center:gcj(first),zoom:13});
const overlays=[];
data.routes.forEach((r,i)=>{const line=new AMap.Polyline({path:r.path.map(gcj),strokeColor:i?'#9aa0a6':'${MAP_BRAND}',strokeWeight:i?4:6,strokeOpacity:i?.55:.9,lineJoin:'round',lineCap:'round'});map.add(line);overlays.push(line);});
data.markers.forEach((m,i)=>{const marker=new AMap.Marker({position:gcj(m),content:'<div class="pin"><span>'+(i+1)+'</span></div>',offset:new AMap.Pixel(-8,-27),title:m.name||${inlineJson(t('地点'))}});map.add(marker);overlays.push(marker);
const info=new AMap.InfoWindow({content:'<b>'+esc(m.name||${inlineJson(t('地点'))})+'</b>'+(m.address?'<br>'+esc(m.address):''),offset:new AMap.Pixel(6,-28)});
marker.on('click',()=>info.open(map,marker.getPosition()));});
if(overlays.length>1)map.setFitView(overlays,false,[${MAP_PADDING},${MAP_PADDING},${MAP_PADDING},${MAP_PADDING}],16);
function esc(v){return String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
</script></body></html>`;
}


// ------------------------------------------------------------------ 左右排版的宽卡（电脑版）

/** 左边彩色区的大号计数：两位数补零（03），超过 99 原样。 */
const padCount = (n) => (n < 10 ? `0${n}` : String(n));
/** 左边彩色区的副标题可以借用的字段（这些字段画进左边后，就不再当未知字段原样列出来）。 */
const LEAD_SUB = ['subtitle', 'summary', 'desc', 'description', 'note'];

function wideKind(type) {
  return ({
    list: t('清单'), choice: t('选择'), stat: t('数据'), custom: t('信息'), map: t('地图'), weather: t('天气'),
  })[type] || '';
}

function wideSection(type) {
  return ({
    list: t('列表内容'), choice: t('可选项'), stat: t('数据指标'), custom: t('详细信息'), map: t('附近地点'), weather: t('实况指标'),
  })[type] || '';
}

/** 左边彩色区：类型小标签、标题、副标题、右下角大号计数。 */
function wideLead(type, title, sub, count, extra = '') {
  return `<aside class="wc-lead wc-lead-${type}">
      <span class="wc-kind">${escapeHtml(wideKind(type))}</span>
      ${title !== '' ? `<h2 class="wc-title">${escapeHtml(title)}</h2>` : ''}
      ${sub !== '' ? `<p class="wc-sub">${escapeHtml(sub)}</p>` : ''}
      ${extra}
      ${count > 0 ? `<span class="wc-count">${padCount(count)}</span>` : ''}
    </aside>`;
}

/** 右边：小标题 + 计数，下面是可滚动的主体。 */
function wideMain(type, countText, body, extraHead = '') {
  return `<section class="wc-main">
      <header class="wc-head"><h3>${escapeHtml(wideSection(type))}</h3>${countText ? `<span class="wc-head-count">${escapeHtml(countText)}</span>` : ''}</header>
      ${extraHead}
      ${body}
    </section>`;
}

function wideRow(index, title, sub, trailing = '', mark = '') {
  return `<li class="wc-row">
      <span class="wc-index">${mark || padCount(index)}</span>
      <div class="wc-row-main">
        <span class="wc-row-title">${escapeHtml(title)}</span>
        ${sub !== '' ? `<span class="wc-row-sub">${escapeHtml(sub)}</span>` : ''}
      </div>
      ${trailing}
    </li>`;
}

function renderWide(type, card, tone, tall = false) {
  const article = (inner) => `<article class="card wide-card wide-${escapeAttr(type)}${tall ? ' tall-card' : ''} tone-${tone}">${inner}</article>`;
  const sub = pick(card, LEAD_SUB);
  if (type === 'list') {
    const rows = pickList(card, FIELDS.rows);
    const items = rows.map((row, index) => {
      const trailing = pick(row, FIELDS.rowTrailing);
      return wideRow(index + 1, pick(row, FIELDS.rowTitle, true), pick(row, FIELDS.rowSub), trailing !== '' ? pill(escapeHtml(trailing)) : '');
    }).join('');
    return article(wideLead(type, pick(card, FIELDS.title), sub, rows.length)
      + wideMain(type, t('{n} 项', { n: rows.length }), cardBody(card, 'list', `<ol class="wc-rows">${items}</ol>`, true, LEAD_SUB)));
  }
  if (type === 'choice') {
    const options = pickList(card, FIELDS.options);
    const items = options.map((option, index) => {
      const selected = pickFlag(option, FIELDS.selected);
      return wideRow(index + 1, pick(option, FIELDS.optionLabel, true), pick(option, FIELDS.optionHint), '', selected ? ICONS.check : '')
        .replace('class="wc-row"', `class="wc-row${selected ? ' selected' : ''}"`);
    }).join('');
    return article(wideLead(type, pick(card, [...FIELDS.prompt, ...FIELDS.title]), sub, options.length)
      + wideMain(type, t('{n} 项', { n: options.length }), cardBody(card, 'choice', `<ol class="wc-rows">${items}</ol>`, true, LEAD_SUB)));
  }
  if (type === 'stat') {
    const items = pickList(card, FIELDS.statItems);
    const tiles = items.map((item) => `<div class="wc-tile">
        <span class="wc-tile-label">${escapeHtml(pick(item, FIELDS.statLabel))}</span>
        <strong class="wc-tile-value">${escapeHtml(pick(item, FIELDS.statValue, true))}</strong>
      </div>`).join('');
    return article(wideLead(type, pick(card, FIELDS.title), sub, items.length)
      + wideMain(type, t('{n} 项', { n: items.length }), cardBody(card, 'stat', `<div class="wc-tiles">${tiles}</div>`, true, LEAD_SUB)));
  }
  if (type === 'custom') {
    const list = pickList(card, FIELDS.lines);
    const items = list.map((line, index) => wideRow(index + 1, pick(line, FIELDS.lineText, true), '')).join('');
    const emoji = pick(card, FIELDS.emoji);
    const glyph = emoji !== '' ? `<span class="wc-emoji">${escapeHtml(emoji)}</span>` : '';
    return article(wideLead(type, pick(card, FIELDS.title), sub, list.length, glyph)
      + wideMain(type, t('{n} 项', { n: list.length }), cardBody(card, 'custom', `<ol class="wc-rows">${items}</ol>`, true, LEAD_SUB)));
  }
  if (type === 'map') return article(renderWideMap(card, tall));
  return article(renderWideWeather(card));
}

/** 手机竖卡地图标题左边的定位图标。 */
const MAP_PIN = '<svg viewBox="0 0 24 24"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/></svg>';

/** 地图宽卡：左边地图（标题浮在左上角），右边地点列表，距离在右侧。 */
function renderWideMap(card, tall = false) {
  const data = cleanMapData(card);
  const hasGeometry = data.markers.length > 0 || data.routes.length > 0;
  const amap = amapDisplayConfig();
  const useAmap = String(card.provider || '').toLowerCase() === 'amap' && Boolean(amap);
  const title = pick(card, FIELDS.title);
  const frame = hasGeometry
    ? `<iframe class="map-frame" title="${escapeHtml(title || t('地图'))}"
        referrerpolicy="no-referrer" loading="lazy"
        srcdoc="${escapeHtml(useAmap ? amapFrameHtml(data, amap) : leafletFrameHtml(data))}"></iframe>`
    : `<div class="map-frame map-empty">${t('暂无有效坐标')}</div>`;
  const source = useAmap ? t('高德地图') : card.provider === 'amap' ? t('高德数据 · 高德底图') : t('高德底图');
  const markers = data.markers.map((marker, index) => wideRow(
    index + 1, marker.name, marker.address || '',
    Number.isFinite(marker.distanceMeters) ? `<span class="wc-distance">${formatDistance(marker.distanceMeters)}</span>` : '',
    String(index + 1),
  )).join('');
  const routes = asArray(card.routes).map((route, index) => pill(
    `${escapeHtml(routeMode(route?.mode) || route?.mode)} · ${formatDistance(route?.distanceMeters)} · ${formatDuration(route?.durationSeconds)}`,
    index === 0 ? 'main' : '',
  )).join('');
  return `<aside class="wc-lead wc-lead-map">
      ${frame}
      <div class="wc-map-title">${tall ? `<span class="wc-map-pin" aria-hidden="true">${MAP_PIN}</span>` : ''}${title !== '' ? `<strong>${escapeHtml(title)}</strong>` : ''}<span>${escapeHtml(tall && pick(card, LEAD_SUB) !== '' ? pick(card, LEAD_SUB) : source)}</span></div>
    </aside>
    ${wideMain('map', t('{n} 个结果', { n: data.markers.length }),
      // 手机竖卡把副标题画在标题行里，就不再当未知字段列在列表下面。
      cardBody(card, 'map', `<ol class="wc-rows wc-pins">${markers}</ol>`, true, tall ? LEAD_SUB : []),
      routes ? `<div class="wc-routes">${routes}</div>` : '')}`;
}

/** 天气宽卡：左边蓝色区放城市、日期、气温和一句说明，右下角是太阳 / 云的插画；右边一格一格的实况指标。 */
function renderWideWeather(card) {
  const kind = weatherKind(card);
  const high = pickNumber(card, FIELDS.high);
  const low = pickNumber(card, FIELDS.low);
  const temp = pickNumber(card, FIELDS.temp);
  const hasRange = Number.isFinite(high) && Number.isFinite(low);
  const current = Number.isFinite(temp);
  const main = current ? temp : hasRange ? high : NaN;
  const desc = pick(card, FIELDS.weatherDesc) || pick(card, FIELDS.condition);
  const date = card.dateLabel || card.date || '';
  // 气温下面的说明：实时天气写「当前气温」，预报写最低 ~ 最高。
  const note = current ? t('当前气温') : hasRange ? `${low}° ~ ${high}°` : '';
  const wind = pick(card, FIELDS.wind);
  const feels = pick(card, ['feelsLike', 'feels_like', 'apparent', 'apparentTemperature']);
  const tiles = [];
  if (feels !== '') tiles.push([t('体感'), /°/.test(String(feels)) ? String(feels) : `${feels}°`]);
  if (current && hasRange) tiles.push([t('最高 / 最低'), `${high}° / ${low}°`]);
  else if (hasRange) tiles.push([t('最高'), `${high}°`], [t('最低'), `${low}°`]);
  if (card.humidity != null && String(card.humidity).trim()) tiles.push([t('湿度'), String(card.humidity)]);
  // 风向和风力合成一格：「东南风 ≤3 级」
  const direction = String(card.windDirection || '').trim();
  const power = String(card.windPower || wind || '').trim();
  if (direction || power) {
    const label = direction ? (/风$/.test(direction) ? direction : `${direction}${t('风')}`) : t('风力');
    tiles.push([label, power || '—']);
  }
  if (!tiles.length && desc) tiles.push([t('天气'), String(desc)]);
  const cells = tiles.map(([label, value]) => `<div class="wc-tile">
      <span class="wc-tile-label">${escapeHtml(label)}</span>
      <strong class="wc-tile-value">${escapeHtml(value)}</strong>
    </div>`).join('');
  const cloudy = !['sunny', 'clear'].includes(kind);
  const sunny = ['sunny', 'clear', 'cloudy'].includes(kind);
  const wet = ['light-rain', 'rain', 'heavy-rain', 'showers', 'thunder', 'snow', 'heavy-snow', 'sleet'].includes(kind);
  const art = `<div class="wc-sky" aria-hidden="true">
      ${sunny ? '<span class="wc-sun"></span>' : ''}
      ${cloudy ? '<span class="wc-cloud back"></span><span class="wc-cloud"></span>' : ''}
      ${wet ? `<span class="wc-drops${kind.includes('snow') || kind === 'sleet' ? ' snow' : ''}"><i></i><i></i><i></i></span>` : ''}
    </div>`;
  return `<aside class="wc-lead wc-lead-weather">
      <span class="wc-city">${escapeHtml(pick(card, FIELDS.city))}</span>
      <p class="wc-sub">${date ? `${escapeHtml(date)}<span class="wc-dot">·</span>` : ''}${escapeHtml(desc)}</p>
      <div class="wc-temp">${Number.isFinite(main) ? escapeHtml(main) : '—'}<span>°</span></div>
      ${note ? `<p class="wc-note">${escapeHtml(note)}</p>` : ''}
      ${art}
    </aside>
    ${wideMain('weather', '', `<div class="card-body scroll"><div class="wc-tiles">${cells}</div></div>`)}`;
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function formatCoord(value) {
  return Number.isFinite(value) ? value.toFixed(5) : '—';
}

function formatDistance(meters) {
  if (!Number.isFinite(meters)) return '—';
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`;
}

function formatDuration(seconds) {
  if (!Number.isFinite(seconds)) return '—';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return t('{n} 分钟', { n: minutes });
  return t('{h} 小时 {m} 分', { h: Math.floor(minutes / 60), m: minutes % 60 });
}

function stringify(value) {
  try {
    return JSON.stringify(value, null, 2);
  } catch (err) {
    return String(value);
  }
}

export function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeAttr(value) {
  return escapeHtml(value).replace(/\s+/g, '-');
}
