import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowDown,
  Check,
  CircleAlert,
  CloudSun,
  LayoutDashboard,
  LoaderCircle,
  MapPin,
  Route,
  Search,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import type { TimelineItem } from '../session/types';
import { t } from '../i18n';

type ToolItem = Extract<TimelineItem, { kind: 'tool' }>;

/** 工具调用在文本区里的一行字：动作 + 关键参数。 */
export function toolLabel(item: ToolItem): { icon: LucideIcon; text: string } {
  const args = item.args || {};
  const value = (key: string) => (typeof args[key] === 'string' ? args[key].trim() : '');
  switch (item.name) {
    case 'tavily_search':
    case 'serp_google_search':
      return {
        icon: Search,
        text: value('query') ? t('搜索「{q}」', { q: value('query') }) : t('搜索'),
      };
    case 'get_client_location':
      return { icon: MapPin, text: t('获取位置') };
    case 'amap_weather':
      return {
        icon: CloudSun,
        text: value('city') ? t('查天气 · {city}', { city: value('city') }) : t('查天气'),
      };
    case 'map_search':
      if (value('operation') === 'route')
        return {
          icon: Route,
          text: [value('origin'), value('destination')].every(Boolean)
            ? t('查路线 · {from} → {to}', { from: value('origin'), to: value('destination') })
            : t('查路线'),
        };
      return {
        icon: MapPin,
        text: `${value('operation') === 'nearby' ? t('找附近') : t('找地点')}${value('query') ? ` · ${value('query')}` : ''}`,
      };
    case 'show_card':
      return {
        icon: LayoutDashboard,
        text: item.cardTitle ? t('展示卡片 · {title}', { title: item.cardTitle }) : t('展示卡片'),
      };
    case '':
      return { icon: Wrench, text: t('正在调用工具') };
    default:
      return { icon: Wrench, text: t('调用 {name}', { name: item.name }) };
  }
}

/** 失败原因说成一句人话；工具原始报错太长时截断（完整内容在高级选项的协议事件里）。 */
function errorText(item: ToolItem) {
  if (item.name === 'show_card' && /card_id/.test(item.error || '')) return t('没找到要展示的卡片');
  const text = (item.error || t('没有成功')).replace(/\s+/g, ' ').trim();
  return text.length > 80 ? `${text.slice(0, 80)}…` : text;
}

function ToolRow({ item, onFocusCard }: { item: ToolItem; onFocusCard?: (id: string) => void }) {
  const { icon: Icon, text } = toolLabel(item);
  const pending = item.status === 'calling' || item.status === 'running';
  const clickable = item.name === 'show_card' && item.status === 'done' && onFocusCard;
  const body = (
    <>
      <Icon size={14} className="tl-tool-icon" />
      <span className="tl-tool-text">{text}</span>
      {pending ? (
        <LoaderCircle size={13} className="tl-tool-state spin" aria-label={t('进行中')} />
      ) : item.status === 'error' ? (
        <CircleAlert size={13} className="tl-tool-state" aria-label={t('失败')} />
      ) : (
        <Check size={13} className="tl-tool-state" aria-label={t('完成')} />
      )}
    </>
  );
  return (
    <div className={`tl-tool ${item.status}`}>
      {clickable ? (
        <button
          className="tl-tool-chip"
          onClick={() => onFocusCard(item.callId)}
          title={t('在卡片区查看')}
        >
          {body}
        </button>
      ) : (
        <span className="tl-tool-chip">{body}</span>
      )}
      {item.status === 'error' && <span className="tl-tool-error">{errorText(item)}</span>}
    </div>
  );
}

type AudioGapItem = Extract<TimelineItem, { kind: 'audio_gap' }>;

/** 一句话是否已经说完（以句末标点结尾）。没说完时，中间插进来的工具调用不打断这句话。 */
export function sentenceFinished(text: string) {
  return /[。！？!?…]["'”’」』）)]*\s*$|[.](?:["'”’)]*)\s*$/.test(text);
}

function AudioGapMarker({ item }: { item: AudioGapItem }) {
  return (
    <span
      className={`tl-audio-gap ${item.severity}`}
      title={t('音频间隔 {n} ms', { n: Math.round(item.gapMs) })}
      aria-label={t('音频间隔 {n} ms', { n: Math.round(item.gapMs) })}
    >
      ·
    </span>
  );
}

/** 跟着最新内容滚动的容器：内容变长时贴在底部，用户往上翻就停住，并给一个「回到最新」。 */
export function FollowScroll({
  deps,
  empty,
  className = '',
  children,
}: {
  deps: unknown;
  /** 没内容时显示的占位；为空则显示 children。 */
  empty: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [follow, setFollow] = useState(true);
  const followRef = useRef(true);
  useLayoutEffect(() => {
    if (followRef.current && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [deps]);
  useEffect(() => {
    if (empty) {
      followRef.current = true;
      setFollow(true);
    }
  }, [empty]);
  const onScroll = () => {
    const el = box.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    followRef.current = atBottom;
    setFollow(atBottom);
  };
  const toLatest = () => {
    followRef.current = true;
    setFollow(true);
    box.current?.scrollTo({ top: box.current.scrollHeight, behavior: 'smooth' });
  };
  return (
    <section className={`transcript ${className}`} aria-label={t('对话内容')}>
      <div className="transcript-scroll" ref={box} onScroll={onScroll}>
        {empty ? <div className="transcript-empty">{empty}</div> : children}
      </div>
      {!follow && !empty && (
        <button className="transcript-latest" onClick={toLatest}>
          <ArrowDown size={14} />
          {t('回到最新')}
        </button>
      )}
    </section>
  );
}

/** 文本区：用户说的话（识别字幕）、模型说的话、思考、工具调用按时间顺序排；默认跟着最新内容走，往上翻时停住。 */
export function Transcript({
  items,
  empty,
  onFocusCard,
}: {
  items: TimelineItem[];
  empty: ReactNode;
  onFocusCard?: (callId: string) => void;
}) {
  const rendered: ReactNode[] = [];
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    if (item.kind === 'speech') {
      // Unit fragments from the same spoken reply share one paragraph,
      // whether or not a gap marker occurs between them.
      // 模型边说边调工具：一句话还没说完（没有句末标点）时，中间插进来的工具调用 / 思考
      // 不打断这句话，先攒着，等这句话说完再排在它后面。
      const parts: ReactNode[] = [item.text];
      const deferred: TimelineItem[] = [];
      let text = item.text;
      let lastSpeech = item;
      let end = index;
      while (end + 1 < items.length) {
        const next = items[end + 1];
        if (next.kind === 'audio_gap') {
          parts.push(<AudioGapMarker key={next.id} item={next} />);
          end += 1;
          continue;
        }
        const unfinished = !sentenceFinished(text);
        if ((next.kind === 'tool' || next.kind === 'think') && unfinished) {
          // 后面还有这句话的下文才往后攒；工具后面没再说话就照常排在这里。
          const resumes = items.slice(end + 2).find((later) => later.kind !== 'tool' && later.kind !== 'think' && later.kind !== 'audio_gap');
          if (resumes?.kind !== 'speech') break;
          deferred.push(next);
          end += 1;
          continue;
        }
        const sameReply =
          next.kind === 'speech' &&
          (deferred.length > 0 ||
            (item.speechId && next.speechId === item.speechId) ||
            (!item.speechId && !next.speechId && items[end].kind === 'audio_gap'));
        if (!sameReply || next.kind !== 'speech') break;
        lastSpeech = next;
        parts.push(next.text);
        text += next.text;
        end += 1;
      }
      rendered.push(
        <p key={item.id} className={`tl-speech ${lastSpeech.open ? 'open' : ''}`}>
          {parts}
        </p>,
      );
      for (const held of deferred) rendered.push(renderOther(held));
      index = end;
      continue;
    }
    if (item.kind === 'audio_gap') {
      // This is only possible when a gap arrives before any speech text. Keep
      // it inside a paragraph so it cannot become a standalone flex row.
      rendered.push(
        <p key={item.id} className="tl-speech tl-audio-gap-only">
          <AudioGapMarker item={item} />
        </p>,
      );
      continue;
    }
    if (item.kind === 'user') {
      // 用户说的话来自语音识别，只是字幕，右对齐成一个气泡。
      rendered.push(
        <div key={item.id} className={`tl-user ${item.open ? 'open' : ''}`}>
          <p className="tl-user-text" title={t('语音识别字幕')}>
            {item.text}
          </p>
        </div>,
      );
      continue;
    }
    rendered.push(renderOther(item));
  }
  function renderOther(item: TimelineItem): ReactNode {
    return (
      item.kind === 'notice' ? (
        <p key={item.id} className="tl-notice">
          {item.text}
        </p>
      ) : item.kind === 'think' ? (
        <div key={item.id} className={`tl-think ${item.open ? 'open' : ''}`}>
          <span className="tl-think-tag">{t('思考')}</span>
          {item.text}
        </div>
      ) : (
        item.kind === 'tool' ? <ToolRow key={item.id} item={item} onFocusCard={onFocusCard} /> : null
      )
    );
  }
  return (
    <FollowScroll deps={items} empty={items.length ? null : empty}>
      <div className="transcript-items" aria-live="polite">
        {rendered}
      </div>
    </FollowScroll>
  );
}
