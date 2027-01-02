import { useEffect, useRef } from 'react';
import brand from '../assets/figma-brand.svg';
import { Copy, RotateCcw } from 'lucide-react';
import type { Message } from '../session/types';
import { MediaPreview } from './MediaPreview';
import { IconButton } from './controls';
import { t } from '../i18n';

export function Messages({
  messages,
  compact = false,
  canRegenerate = false,
  onRegenerate,
}: {
  messages: Message[];
  compact?: boolean;
  canRegenerate?: boolean;
  onRegenerate?: (id: string) => void;
}) {
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [messages]);
  return (
    <div
      className={`messages ${compact ? 'compact' : ''}`}
      aria-live="polite"
      aria-relevant="additions text"
    >
      {messages.map((message) => {
        const assistant = message.role === 'assistant';
        const text = message.text;
        return (
          <article
            key={message.id}
            className={`message ${message.role} ${message.failed ? 'failed' : ''}`}
          >
            {assistant && (
              <div className="message-byline">
                <img className="mini-brand" src={brand} alt="" /> MiniCPM-o 5.5
              </div>
            )}
            <div className="message-content">
              {Array.isArray(message.content)
                ? message.content.map((part, index) =>
                    part.type === 'text' ? (
                      <span className="ordered-text" key={index}>
                        {part.text}
                      </span>
                    ) : (
                      <MediaPreview key={index} part={part} />
                    ),
                  )
                : text ||
                  (message.pending ? (
                    <span className="typing-dots">
                      <i />
                      <i />
                      <i />
                    </span>
                  ) : message.failed ? (
                    t('这次回答未完成。')
                  ) : (
                    t('本轮没有文本输出。')
                  ))}
              {message.pending && text && <span className="text-caret" />}
            </div>
            {assistant && !message.pending && !compact && (onRegenerate || text) && (
              <div className="message-actions">
                {onRegenerate && (
                  <IconButton
                    label={t('重新生成（清除后续消息）')}
                    disabled={!canRegenerate}
                    onClick={() => onRegenerate(message.id)}
                  >
                    <RotateCcw size={14} />
                  </IconButton>
                )}
                {text && (
                  <IconButton
                    label={t('复制回答')}
                    onClick={() => {
                      navigator.clipboard?.writeText(text).catch(() => {});
                    }}
                  >
                    <Copy size={14} />
                  </IconButton>
                )}
              </div>
            )}
          </article>
        );
      })}
      <div ref={bottom} />
    </div>
  );
}
