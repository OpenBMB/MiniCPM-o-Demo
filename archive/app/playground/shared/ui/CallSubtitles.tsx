import { useEffect, useRef } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import orbIdle from '../assets/orb-idle.gif';
import type { TimelineItem } from '../session/types';
import { sentenceFinished } from './Transcript';
import { t } from '../i18n';

export interface ConversationLine {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  speechId?: string;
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
    if (!text.trim()) continue;
    const role = item.kind === 'user' ? 'user' : 'assistant';
    const speechId = item.kind === 'speech' ? item.speechId : undefined;
    const prev = lines[lines.length - 1];
    if (
      joinable &&
      prev?.role === role &&
      (role === 'user' || bridged || !prev.speechId || !speechId || prev.speechId === speechId)
    ) {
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

/**
 * 电脑版主入口底部的字幕区：一行一句，「你」是用户说的话，「O5.5」是模型的回答。
 * 用户的话来自高级选项里的「语音识别」（时间线里的 user 条目），没开识别就只有模型的回答。
 * 折叠时最多露出 2 行，展开时最多 4 行，更早的内容上下滑动查看；有新内容时自动滚到最下面。
 */
export function CallSubtitles({
  timeline,
  expanded,
  onToggle,
  overVideo = false,
  mobile = false,
}: {
  timeline: TimelineItem[];
  expanded: boolean;
  onToggle: () => void;
  overVideo?: boolean;
  /** 手机版：每行左边一个小头像，名字在上、文字在下。 */
  mobile?: boolean;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const lines = conversationLines(timeline);
  const last = lines[lines.length - 1];
  useEffect(() => {
    const box = scroller.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [lines.length, last?.text, expanded]);
  return (
    <div
      className={`call-subtitles ${expanded ? 'expanded' : ''} ${overVideo ? 'over-video' : ''} ${mobile ? 'mobile' : ''}`}
      role="log"
      aria-live="polite"
      aria-label={t('字幕')}
    >
      <div className="call-subtitles-scroll" ref={scroller}>
        {lines.length ? (
          lines.map((m) => (
            <p key={m.id} className={m.role}>
              {mobile &&
                (m.role === 'user' ? (
                  <i className="call-avatar" aria-hidden="true">
                    1
                  </i>
                ) : (
                  <img className="call-avatar" src={orbIdle} alt="" aria-hidden="true" />
                ))}
              <b>{m.role === 'user' ? (mobile ? t('说话人 1') : t('你')) : 'O5.5'}</b>
              <span>{m.text}</span>
            </p>
          ))
        ) : (
          <p className="call-subtitles-empty">{t('说话后，字幕会出现在这里。')}</p>
        )}
      </div>
      <button
        type="button"
        className="call-subtitles-toggle"
        aria-label={expanded ? t('收起字幕') : t('展开字幕')}
        title={expanded ? t('收起字幕') : t('展开字幕')}
        aria-expanded={expanded}
        onClick={onToggle}
      >
        {expanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
      </button>
    </div>
  );
}

/**
 * 「对话记录」：盖在右侧会话区上，内容和字幕区一样；你说的话靠右（浅蓝气泡），O5.5 的回答靠左（浅灰气泡、蓝字）。
 * 有新内容时自动滚到最下面。
 */
export function ConversationRecord({ timeline }: { timeline: TimelineItem[] }) {
  const scroller = useRef<HTMLDivElement>(null);
  const lines = conversationLines(timeline);
  const last = lines[lines.length - 1];
  useEffect(() => {
    const box = scroller.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [lines.length, last?.text]);
  return (
    <section className="conversation-record" aria-label={t('对话记录')}>
      <h2>{t('对话记录')}</h2>
      <div className="conversation-scroll" ref={scroller} role="log" aria-live="polite">
        {lines.length ? (
          lines.map((m) => (
            <div key={m.id} className={`conversation-line ${m.role}`}>
              <span className="conversation-who">{m.role === 'user' ? t('你') : 'O5.5'}</span>
              <p>{m.text}</p>
            </div>
          ))
        ) : (
          <p className="conversation-empty">{t('开始对话后，你和 O5.5 说的话会出现在这里。')}</p>
        )}
      </div>
    </section>
  );
}
