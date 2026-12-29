import { useLayoutEffect, useRef, useState } from 'react';
import { LayoutGrid, MessageSquareText, PanelLeft, Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import { fitCardText, isWideCard, renderCard } from '../../uicard/web/card-view.js';
import { mobileCardLabel } from '../../uicard/web/card-label.js';
import uicardCss from '../../uicard/web/uicard.css?raw';
import type { CaseId, CardSnapshot, TimelineItem, UnitRecord } from '../shared/session/types';
import { Transcript } from '../shared/ui/Transcript';
import { UnitView } from '../shared/ui/UnitView';
import { UnitRuler } from '../shared/ui/UnitRuler';
import { ViewSwitch, type SideView } from '../shared/ui/ViewSwitch';
import orbIdle from '../shared/assets/orb-idle.gif';
import { ConversationRecord, conversationLines } from '../shared/ui/CallSubtitles';
import { DeskHeader } from './DeskHeader';
import type { Lang } from '../shared/i18n';
import { t } from '../shared/i18n';

/** 一段已经结束的会话：只在这次打开网页期间保留。 */
export interface SessionRecord {
  id: string;
  number: number;
  /** 小模型取的名字；还没取到时显示「会话 N」。 */
  title?: string;
  /** Absent for the main entrance; each Gallery Agent owns its own history. */
  agentId?: CaseId;
  sceneState?: unknown;
  tools: boolean;
  camera: boolean;
  /** 画面用的是共享屏幕（对话中换过来源时，按最后用的算）。 */
  screen?: boolean;
  live: boolean;
  timeline: TimelineItem[];
  /** 逐 Unit 的裸输出（开了工具的会话才有）。 */
  units: UnitRecord[];
  cards?: CardSnapshot;
  /** 这段会话的会话 ID / Trace ID（高级选项「本次会话信息」里显示）。 */
  sessionId?: string;
  traceId?: string;
}

/** 卡片是 480 的正方形，按卡片区短边整张等比缩放（与 uicard/web/scene.js 的 fitCard 一致）。 */
const CARD_SIZE = 480;
const MAX_FIT = 1.6;
/** 手机竖卡的基准宽度（与 uicard/web/scene.js 一致）。 */
const TALL_WIDTH = 340;
/** 电脑版宽卡（760×440）按原尺寸显示，不放大。 */
const MAX_FIT_WIDE = 1;

/** 用交互卡片自己的画法重画存下来的卡片，样式与会话中一致。 */
function CardArchive({
  mobile,
  cards,
  current,
  onSelect,
}: {
  mobile: boolean;
  cards: CardSnapshot;
  current: number;
  onSelect: (index: number) => void;
}) {
  const item = cards.items[current];
  const slot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = slot.current;
    if (!node) return;
    const fit = () => {
      const box = node.firstElementChild as HTMLElement | null;
      const rect = node.getBoundingClientRect();
      // 和会话中一致（uicard/web/scene.js 的 fitCard）：卡片槽画了边框时四周留出 --uc-slot-inset。
      const inset = parseFloat(getComputedStyle(node).getPropertyValue('--uc-slot-inset')) || 0;
      const width = rect.width - inset * 2;
      const height = rect.height - inset * 2;
      if (!box || width <= 0 || height <= 0) return;
      if (box.classList.contains('tall')) {
        // 手机竖卡：按宽度缩放（基准宽 340），高度随卡片区拉满。
        const scale = Math.min(width / TALL_WIDTH, MAX_FIT);
        box.style.setProperty('--fit', String(scale));
        box.style.height = `${height / scale}px`;
        fitCardText(box.firstElementChild);
        return;
      }
      // 方卡 480×480，电脑版宽卡 760×440：按卡片自己的尺寸缩放。
      const cardWidth = box.offsetWidth || CARD_SIZE;
      const cardHeight = box.offsetHeight || CARD_SIZE;
      box.style.setProperty(
        '--fit',
        String(Math.min(height / cardHeight, width / cardWidth, box.classList.contains('wide') ? MAX_FIT_WIDE : MAX_FIT)),
      );
      fitCardText(box.firstElementChild);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(node);
    return () => observer.disconnect();
  }, [item]);
  const options = cards.items.map((entry, index) => (
    <button
      key={index}
      type="button"
      className={`uc-chip ${index === current ? 'active' : ''}`}
      title={entry.label}
      onClick={() => onSelect(index)}
    >
      {mobile ? mobileCardLabel(entry.label) : entry.label}
    </button>
  ));
  return (
    <div className="scene-host visible" data-demo="uicard">
      <style>{uicardCss}</style>
      <div className="scene-mount">
        <div className="stage">
          <div className="uc-root">
            <section className="uc-cards">
              {item ? (
                <div className="uc-card-slot" ref={slot}>
                  <div
                    className={`uc-card-box${!mobile && isWideCard(item.card) ? ' wide' : ''}${mobile && isWideCard(item.card) ? ' tall' : ''}`}
                    dangerouslySetInnerHTML={{ __html: renderCard(item.card, { wide: !mobile && isWideCard(item.card), tall: mobile && isWideCard(item.card) }) }}
                  />
                </div>
              ) : (
                <div className="uc-card-slot">
                  <div className="uc-empty">{t('这次会话没有展示卡片。')}</div>
                </div>
              )}
              {cards.items.length > 0 && (
                <div className="uc-strip">
                  <span className="uc-strip-title">{t('卡片切换')}</span>
                  {mobile ? <div className="uc-strip-options">{options}</div> : options}
                </div>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}

export function SessionArchive({
  mobile = false,
  record,
  onNew,
  onLang,
  openHelp,
  developer = false,
  setDeveloper,
  developerPanel,
  showSide = true,
  onHistory,
  onGallery,
}: {
  mobile?: boolean;
  record: SessionRecord;
  onNew: () => void;
  onLang: (next: Lang) => void;
  /** 电脑版顶栏右侧的「使用说明 · 高级选项」，和对话页一致。 */
  openHelp?: () => void;
  developer?: boolean;
  setDeveloper?: (value: boolean) => void;
  /** 打开高级选项时显示在右边的面板。 */
  developerPanel?: ReactNode;
  /** 右侧「对话 / Unit」面板：电脑版只在高级选项里开了「启用调试对话Unit」时显示。 */
  showSide?: boolean;
  /** 手机版顶部「会话记录」按钮：打开会话记录列表。 */
  onHistory?: () => void;
  /** 顶栏的「Agent Gallery」（电脑版）/ 手机版顶部「Gallery」按钮。 */
  onGallery?: () => void;
}) {
  const desk = !mobile;
  const cards = record.cards || { items: [], current: -1 };
  const [current, setCurrent] = useState(Math.max(0, cards.current));
  const [sideView, setSideView] = useState<SideView>('chat');
  // 结束了的会话也能看「对话记录」（会话记录在刷新网页前一直保留）。
  const [recordOpen, setRecordOpen] = useState(false);
  return (
    <div className={`experience ${developer ? 'with-developer' : ''}`}>
      <main className={`workspace main-workspace desk-workspace ${desk ? 'archive-workspace' : 'mobile-desk mobile-archive'}`} id="experience-panel">
        {!desk ? (
          // 手机版：和对话页一样的第二行，左边「会话记录」「Gallery」，右边「对话记录」。
          <header className="workspace-header mobile-desk-toolbar">
            {onHistory && (
              <button type="button" className="mobile-history" aria-label={t('会话记录')} title={t('会话记录')} aria-haspopup="dialog" onClick={onHistory}>
                <PanelLeft size={20} />
              </button>
            )}
            {onGallery && (
              <button type="button" className="mobile-pill" onClick={onGallery} title={t('看看更多玩法')}>
                <LayoutGrid size={17} />
                <span>Gallery</span>
              </button>
            )}
            <button
              type="button"
              className={`mobile-pill record ${recordOpen ? 'on' : ''}`}
              aria-pressed={recordOpen}
              onClick={() => setRecordOpen(!recordOpen)}
            >
              <MessageSquareText size={17} />
              <span>{recordOpen ? t('关闭对话记录') : t('对话记录')}</span>
            </button>
          </header>
        ) : (
          // 电脑版：和对话页同一条顶栏（左边 Agent Gallery，右边使用说明 · 高级选项 · 中/EN），不显示会话标题。
          <DeskHeader
            onGallery={onGallery}
            openHelp={openHelp || (() => {})}
            developer={developer}
            onDeveloper={() => setDeveloper?.(!developer)}
            onLang={onLang}
          />
        )}
        <div className="workspace-content">
          <p className="archive-note">{t('这段会话已经结束，只能查看；模型不记得其中的内容。')}</p>
          <div className={`main-stage desk-stage ${showSide ? 'with-side' : ''} ${recordOpen ? 'record-open' : ''}`}>
            <section className="stage-left">
              {/* 有聊天内容才显示「对话记录」 */}
              {desk && conversationLines(record.timeline).length > 0 && (
                <button
                  type="button"
                  className={`record-toggle ${recordOpen ? 'on' : ''}`}
                  aria-pressed={recordOpen}
                  onClick={() => setRecordOpen(!recordOpen)}
                >
                  {recordOpen ? t('关闭对话记录') : t('对话记录')}
                </button>
              )}
              {recordOpen && <ConversationRecord timeline={record.timeline} />}
              {desk && <UnitRuler units={record.units} />}
              <div className="stage-focus">
                {cards.items.length ? (
                  <div className="card-area">
                    <CardArchive mobile={mobile} cards={cards} current={current} onSelect={setCurrent} />
                  </div>
                ) : (
                  // 这段会话没有卡片：和没开始对话时一样，中间放「自然对话」的动图和文案。
                  <div className="stage-orb desk-orb">
                    <img className="state-orb" src={orbIdle} alt="" aria-hidden="true" draggable={false} />
                    <h1>{t('自然对话')}</h1>
                    <p>{t('打开麦克风，随时开口，也随时打断。')}</p>
                  </div>
                )}
              </div>
              <div className="stage-dock">
                <div className="live-controls archive-controls">
                  <button className="desk-start-button" onClick={onNew}>
                    <Plus size={16} />
                    {t('开始新会话')}
                  </button>
                </div>
              </div>
            </section>
            {showSide && (
            <aside className="stage-side">
              {record.tools && (
                <div className="side-head">
                  <ViewSwitch value={sideView} onChange={setSideView} />
                </div>
              )}
              {record.tools && sideView === 'units' ? (
                <UnitView
                  units={record.units}
                  empty={<p className="transcript-hint">{t('这段会话没有处理任何 Unit。')}</p>}
                />
              ) : (
                <Transcript
                  items={record.timeline}
                  onFocusCard={
                    record.tools
                      ? (id) => {
                          const index = cards.items.findIndex((entry) => entry.toolCallId === id);
                          if (index >= 0) setCurrent(index);
                        }
                      : undefined
                  }
                  empty={<p className="transcript-hint">{t('这段会话里模型没有说话。')}</p>}
                />
              )}
            </aside>
            )}
          </div>
        </div>
      </main>
      {developer && developerPanel}
    </div>
  );
}
