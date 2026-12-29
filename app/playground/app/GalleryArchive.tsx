import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Plus } from 'lucide-react';
import type { CaseDefinition, Scene } from '../shared/session/types';
import type { SessionRecord } from './SessionArchive';
import { Transcript } from '../shared/ui/Transcript';
import { UnitView } from '../shared/ui/UnitView';
import { ViewSwitch, type SideView } from '../shared/ui/ViewSwitch';
import { LangSwitch } from '../shared/ui/LangSwitch';
import { t, type Lang } from '../shared/i18n';
import { GalleryFocus } from './GalleryFocus';
import { UnitRuler } from '../shared/ui/UnitRuler';
import { ConversationRecord } from '../shared/ui/CallSubtitles';
import { DeskHeader } from './DeskHeader';

/** Restore display state directly; replaying tool calls would execute them again. */
function ArchivedScene({ definition, state }: { definition: CaseDefinition; state: unknown }) {
  const mount = useRef<HTMLDivElement>(null);
  const [css, setCss] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false;
    let scene: Scene | undefined;
    void definition
      .loadScene?.()
      .then((factory) => {
        if (cancelled || !mount.current) return;
        setCss(factory.css);
        const stage = document.createElement('div');
        stage.className = 'stage';
        mount.current.replaceChildren(stage);
        scene = factory.create({
          stageEl: stage,
          demoId: definition.id,
          readOnly: true,
          getClient: () => null,
          api: {
            base: '',
            url: () => {
              throw new Error('Archived scenes cannot call tools');
            },
          },
          assets: { base: '', url: (path) => path },
          shell: { setStatus() {} },
        });
        if (state !== undefined) scene.restore?.(state);
        scene.render();
      })
      .catch((error) => {
        if (!cancelled) setError(error instanceof Error ? error.message : String(error));
      });
    return () => {
      cancelled = true;
      scene?.dispose?.();
    };
  }, [definition, state]);
  return (
    <div className="scene-host visible" data-demo={definition.id}>
      <style>{css}</style>
      {error && <p role="alert">{error}</p>}
      <div className="scene-mount" ref={mount} />
    </div>
  );
}

export function GalleryArchive({
  definition,
  record,
  onNew,
  onLang,
  desk,
}: {
  definition: CaseDefinition;
  record: SessionRecord;
  onNew: () => void;
  onLang: (lang: Lang) => void;
  /** 电脑版：顶栏和对话页同一条（左边 Agent Gallery），不显示会话标题。手机版不传。 */
  desk?: { onGallery: () => void; openHelp: () => void; onDeveloper: () => void };
}) {
  const [sideView, setSideView] = useState<SideView>('chat');
  // 这几个 Agent 对话中右边是「对话记录」（灵感画板、外部事件左边还有 Unit 刻度），回看时保持一致。
  const call = Boolean(desk) && ['board', 'rejection', 'standalone'].includes(definition.id);
  return (
    <div className="experience">
      <main className={`workspace gallery-workspace gallery-archive ${desk ? 'desk-workspace archive-workspace' : ''}`} id="experience-panel">
        {desk ? (
          <DeskHeader
            onGallery={desk.onGallery}
            openHelp={desk.openHelp}
            onDeveloper={desk.onDeveloper}
            onLang={onLang}
          />
        ) : (
          <header className="workspace-header">
            <div className="breadcrumb">
              <button className="back-button" onClick={onNew}>
                <ArrowLeft size={15} />
                {t(definition.label)}
              </button>
              <strong>{record.title || t('会话 {n}', { n: record.number })}</strong>
            </div>
            <div className="workspace-actions">
              <LangSwitch onChange={onLang} />
            </div>
          </header>
        )}
        <div className="workspace-content">
          <p className="gallery-archive-note">
            {t('这段会话已经结束，只能查看；模型不记得其中的内容。')}
          </p>
          <div className={`main-stage gallery-stage gallery-stage-${definition.id} ${call ? 'gallery-call' : ''}`}>
            <section className="stage-left">
              {call && definition.id !== 'rejection' && <UnitRuler units={record.units} />}
              <GalleryFocus definition={definition}>
                <ArchivedScene definition={definition} state={record.sceneState} />
              </GalleryFocus>
              <div className="stage-dock">
                <div className="live-controls archive-controls">
                  <button className="primary-button" onClick={onNew}>
                    <Plus size={16} />
                    {t('开始新会话')}
                  </button>
                </div>
              </div>
            </section>
            {call ? (
              <aside className="stage-side">
                <ConversationRecord timeline={record.timeline} />
              </aside>
            ) : (
            <aside className="stage-side">
              <div className="side-head">
                <ViewSwitch value={sideView} onChange={setSideView} />
              </div>
              {sideView === 'units' ? (
                <UnitView
                  units={record.units}
                  empty={<p className="transcript-hint">{t('这段会话没有处理任何 Unit。')}</p>}
                />
              ) : (
                <Transcript
                  items={record.timeline}
                  empty={<p className="transcript-hint">{t('这段会话里模型没有说话。')}</p>}
                />
              )}
            </aside>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
