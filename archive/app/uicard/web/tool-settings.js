// 交互卡片的工具设置（每个工具最短多久返回）：高级选项里改，场景执行工具时读，改完下一次工具调用就生效。
// 只在这次打开页面期间有效，刷新后回到默认（网站还没有用户的概念）。

import { t } from '../../shared/core/i18n.js';

/** 可以设最短返回时间的工具，按高级选项里的显示顺序。 */
export const TIMED_TOOLS = [
  { tool: 'get_client_location', label: () => t('定位') },
  { tool: 'amap_weather', label: () => t('天气') },
  { tool: 'map_search', label: () => t('地图') },
  { tool: 'tavily_search', label: () => t('搜索') },
  { tool: 'show_card', label: () => t('展示卡片') },
];

/** 每个工具的最短返回时间（毫秒），0 表示不等。比这快就等到这个时间再返回，比这慢就照常返回。 */
let settings = Object.fromEntries(TIMED_TOOLS.map(({ tool }) => [tool, 0]));

export function loadToolSettings() {
  return { ...settings };
}

export function saveToolSettings(next) {
  settings = { ...settings, ...next };
}
