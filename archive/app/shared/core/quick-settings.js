// Quick setting（快捷设置）的通用部分。
//
// 一个 quick setting = 一份场景预设的输入形态：有序 system segments，选一次同时切换。
// 预算、调度方式、tts_pad 口径不在这里：它们由所选 API 端点上部署的模型决定
// （会话前从 <端点>/v1/info 查到后展示），Demo 不发送也不覆盖。
// 具体有哪些 preset 由各 demo 自己定义，这里只放跨 demo 复用的工具。

/** 下拉框里「自定义」那一项的 id；任何 demo 的 preset 都不得占用它。 */
export const QUICK_SETTING_CUSTOM = 'custom';

/** 深拷贝一份 preset，避免页面编辑污染 demo 的模板常量。 */
export function cloneQuickSetting(setting) {
  return {
    segments: cloneSegments(setting?.segments || []),
  };
}

export function cloneSegments(segments) {
  return JSON.parse(JSON.stringify(segments));
}

function textSegments(sourceSegments) {
  return cloneSegments(sourceSegments || []).filter((segment) => segment.kind === 'text');
}

/** 在 preset 原始 segments 前面拼一段 prefix 文本。 */
export function buildPrependedSetting(prefixText, sourceSegments) {
  return {
    segments: [{ kind: 'text', text: prefixText }, ...textSegments(sourceSegments)],
  };
}

/** Gallery：统一前缀 → 任务正文。 */
export function buildPresetSetting(prefixText, sourceSegments) {
  const segments = textSegments(sourceSegments);
  const taskText = segments.map((segment) => segment.text).join('\n\n');
  if (!taskText.trim()) throw new Error('Missing task text in preset defaults');
  return { segments: [{ kind: 'text', text: prefixText }, ...segments] };
}
