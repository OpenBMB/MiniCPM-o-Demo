import { useState, type ReactNode } from 'react';
import type { CaseDefinition, SessionSettings, SessionView } from '../shared/session/types';
import type { SessionController } from '../shared/session/controller';
import { SceneHost } from '../shared/ui/SceneHost';
import { Transcript } from '../shared/ui/Transcript';
import { UnitView } from '../shared/ui/UnitView';
import { UnitRuler } from '../shared/ui/UnitRuler';
import { ConversationRecord } from '../shared/ui/CallSubtitles';
import { ViewSwitch, type SideView } from '../shared/ui/ViewSwitch';
import { t } from '../shared/i18n';
import { GalleryFocus } from './GalleryFocus';
import './gallery-stage.css';

/** Gallery-only composition; the main entrance keeps its own stage and controls. */
export function GalleryStage({
  definition,
  settings,
  controller,
  view,
  live,
  dock,
  composer,
  videoPanel,
  call = false,
  onReady,
}: {
  definition: CaseDefinition;
  settings: SessionSettings;
  controller: SessionController;
  view: SessionView;
  live: boolean;
  dock: ReactNode;
  composer?: ReactNode;
  videoPanel?: ReactNode;
  /** 对话中（及结束后仍有内容时）的版面：左边 Unit 刻度，右边「对话记录」面板。 */
  call?: boolean;
  onReady: () => void;
}) {
  const [sideView, setSideView] = useState<SideView>('chat');
  // 新版设计稿：Gallery 体验页不显示右侧「对话 / Unit」面板，场景铺满整行；需要摄像头画面的体验仍保留右栏放画面。
  // （对话 / Unit 的代码保留，把 showSide 改回 true 即恢复。）
  const showSide = Boolean(videoPanel) || call;

  return (
    <div className={`main-stage gallery-stage gallery-stage-${definition.id} ${showSide ? '' : 'no-side'} ${call ? 'gallery-call' : ''}`}>
      <section className="stage-left">
        {call && definition.id !== 'rejection' && <UnitRuler units={view.units} />}
        <GalleryFocus definition={definition} composer={composer}>
          <SceneHost
            definition={definition}
            controller={controller}
            settings={settings}
            visible
            onReady={onReady}
          />
        </GalleryFocus>
        <div className="stage-dock">{dock}</div>
      </section>
      {call ? (
        <aside className="stage-side">
          <ConversationRecord timeline={view.timeline} />
        </aside>
      ) : showSide && <aside className={`stage-side ${videoPanel ? 'with-camera' : ''}`}>
        {videoPanel && <div className="side-camera">{videoPanel}</div>}
        <div className="side-head">
          <ViewSwitch value={sideView} onChange={setSideView} />
        </div>
        {sideView === 'units' ? (
          <UnitView
            units={view.units}
            empty={
              <p className="transcript-hint">
                {live
                  ? t('等模型处理第一个 Unit')
                  : t('开始对话后，这里按 Unit 列出模型每一秒收到的事件和生成的内容。')}
              </p>
            }
          />
        ) : (
          <Transcript
            items={view.timeline}
            empty={
              <p className="transcript-hint">
                {live ? t('我在听，说说看吧') : t('开始对话后，我说的话会出现在这里。')}
              </p>
            }
          />
        )}
      </aside>}
    </div>
  );
}
