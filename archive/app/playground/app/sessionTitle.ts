import type { TimelineItem, UnitRecord } from '../shared/session/types';
import { applicationUrl } from '../shared/session/urls';
import type { Lang } from '../shared/i18n';

// 会话取名分两次：有了实际内容先取一个临时名字，挂断时按整段再取一次覆盖。
// 语音对话开头常是寒暄，所以不在第一次回复后就取：等模型调过工具，或说的话攒够一定字数。
const SPOKEN_ENOUGH = 40;
const MAX_TRANSCRIPT = 6000;
type TitleContext = { agent: string; units: UnitRecord[] };

function spokenLength(timeline: TimelineItem[]) {
  return timeline.reduce(
    (sum, item) => sum + (item.kind === 'speech' ? item.text.trim().length : 0),
    0,
  );
}

/** 内容够不够取临时名字。 */
export function readyForTitle(timeline: TimelineItem[], context?: TitleContext) {
  return (
    timeline.some((item) => item.kind === 'tool' && item.status === 'done') ||
    spokenLength(timeline) >= SPOKEN_ENOUGH ||
    Boolean(
      context &&
      (timeline.some((item) => item.kind === 'think' && item.text.trim().length >= 20) ||
        hasExternalInput(context)),
    )
  );
}

/** 有没有任何能取名的内容（挂断时用：什么都没有就不取）。 */
export function hasContent(timeline: TimelineItem[], context?: TitleContext) {
  return (
    timeline.some((item) => (item.kind === 'speech' ? item.text.trim() : item.kind === 'tool')) ||
    Boolean(
      context &&
      (timeline.some((item) => item.kind === 'think' && item.text.trim()) ||
        hasExternalInput(context)),
    )
  );
}
function hasExternalInput(context: TitleContext) {
  return context.units.some((unit) =>
    unit.inputs.some((input) => input.kind === 'event' && input.text.trim()),
  );
}

/** 把文本区整理成给小模型看的记录：说的话、思考、工具和卡片标题。 */
function transcript(timeline: TimelineItem[], context?: TitleContext) {
  const lines = timeline.flatMap((item) => {
    if (item.kind === 'user') return item.text.trim() ? [`用户说：${item.text.trim()}`] : [];
    if (item.kind === 'speech') return item.text.trim() ? [`助手说：${item.text.trim()}`] : [];
    if (item.kind === 'think') return item.text.trim() ? [`助手思考：${item.text.trim()}`] : [];
    if (item.kind === 'tool') {
      const args = JSON.stringify(item.args || {});
      const card = item.cardTitle ? `，展示卡片「${item.cardTitle}」` : '';
      return [`调用工具 ${item.name}(${args})${card}`];
    }
    return [];
  });
  if (context) {
    lines.unshift(`体验：${context.agent}`);
    lines.push(
      ...context.units.flatMap((unit) =>
        unit.inputs
          .filter((input) => input.kind === 'event')
          .map((input) => `外部消息：${input.text}`),
      ),
    );
  }
  const text = lines.join('\n');
  // 太长时保留开头和结尾：开头是用户来意，结尾是最后聊到的事。
  return text.length > MAX_TRANSCRIPT
    ? `${text.slice(0, MAX_TRANSCRIPT / 2)}\n……\n${text.slice(-MAX_TRANSCRIPT / 2)}`
    : text;
}

/** 请小模型取名；没配置或失败时返回空，侧栏保持「会话 N」。 */
export async function requestTitle(timeline: TimelineItem[], lang: Lang, context?: TitleContext) {
  try {
    const response = await fetch(applicationUrl('', '/api/demos/_title'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript: transcript(timeline, context), lang }),
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) return '';
    const body = await response.json();
    return typeof body.title === 'string' ? body.title.trim() : '';
  } catch {
    return '';
  }
}
