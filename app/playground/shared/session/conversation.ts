import type { TimelineItem } from './types';

export interface ConversationLine {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  speechId?: string;
}

/** 一句话是否已经说完（以句末标点结尾）。没说完时，中间插进来的工具调用不打断这句话。 */
export function sentenceFinished(text: string) {
  return /[。！？!?…]["'”’」』）)]*\s*$|[.](?:["'”’)]*)\s*$/.test(text);
}

/** 把时间线整理成一句一行的对话：字幕区和「对话记录」共用，两边显示的内容完全一致。 */
export function conversationLines(timeline: TimelineItem[]): ConversationLine[] {
  // 时间线里模型的话按 Unit（约 1 秒）切成很多小段，方便右侧记录和调试；字幕里要读成整句：
  // 同一次回答（同一个 speechId）的小段拼成一行；用户连着说的几段也拼成一行。
  // 思考、音频间隔不打断拼接；工具调用会把前后分成两次回答——
  // 但模型一句话还没说完（没有句末标点）就调了工具时，工具前后仍是同一句话，接着拼。
  const lines: ConversationLine[] = [];
  let joinable = false;
  let bridged = false;
  for (const item of timeline) {
    if (item.kind === 'tool' || item.kind === 'notice') {
      const last = lines[lines.length - 1];
      bridged = item.kind === 'tool' && joinable && last?.role === 'assistant' && !sentenceFinished(last.text);
      joinable = bridged;
      continue;
    }
    if (item.kind !== 'user' && item.kind !== 'speech') continue;
    const text = item.text;
    const role = item.kind === 'user' ? 'user' : 'assistant';
    const speechId = item.kind === 'speech' ? item.speechId : undefined;
    const prev = lines[lines.length - 1];
    const sameLine =
      joinable &&
      prev?.role === role &&
      (role === 'user' || bridged || !prev.speechId || !speechId || prev.speechId === speechId);
    if (!text.trim()) {
      // Italian normalization can leave the word separator in its own Unit
      // fragment (for example between "nel" and "diciotto..."). Keep a
      // whitespace-only speech fragment when it continues the same reply so
      // dropping it cannot glue adjacent words together.
      if (item.kind === 'speech' && text && sameLine && prev) {
        prev.text += text;
        prev.speechId ||= speechId;
        bridged = false;
      }
      continue;
    }
    if (sameLine && prev) {
      // 模型的小段原样相连（英文单词间的空格在小段自己的文字里）。
      // 用户的几句识别结果各自去掉首尾空白，只有英文之间补一个空格，中文直接相连。
      if (role === 'user') {
        const head = prev.text.trimEnd();
        const tail = text.trim();
        prev.text = head + (/[A-Za-z0-9.,!?]$/.test(head) && /^[A-Za-z0-9]/.test(tail) ? ' ' : '') + tail;
      } else prev.text += text;
      prev.speechId ||= speechId;
    } else {
      lines.push({ id: item.id, role, text, speechId });
    }
    joinable = true;
    bridged = false;
  }
  for (const line of lines) line.text = line.text.trim();
  return lines;
}
