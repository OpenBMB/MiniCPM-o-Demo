import { useEffect, useRef } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import orbIdle from '../assets/orb-idle.gif';
import type { TimelineItem } from '../session/types';
import { conversationLines } from '../session/conversation';
import { t } from '../i18n';

export { conversationLines } from '../session/conversation';
export type { ConversationLine } from '../session/conversation';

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
