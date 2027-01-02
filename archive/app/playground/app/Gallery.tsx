import { ArrowLeft, ArrowUpRight, LayoutGrid, PanelLeft } from 'lucide-react';
import type { CaseId } from '../shared/session/types';
import { galleryCases } from './registry';
import { LangSwitch } from '../shared/ui/LangSwitch';
import type { Lang } from '../shared/i18n';
import { t } from '../shared/i18n';
import { DeskHeader } from './DeskHeader';

export function Gallery({
  onOpen,
  onBack,
  onLang,
  desk,
  onHistory,
}: {
  onOpen: (id: CaseId) => void;
  onBack: () => void;
  onLang: (next: Lang) => void;
  /** 电脑版：顶栏和主入口共用同一条（不动），Agent Gallery 内容放在下面的白色面板里。手机版不传。 */
  desk?: { openHelp: () => void; onDeveloper: () => void };
  /** 手机版：顶部和首页一样一行「会话记录 · Gallery」，再点 Gallery 回首页。 */
  onHistory?: () => void;
}) {
  const cards = (
    <div className="gallery-grid">
      {galleryCases.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            className="gallery-card"
            style={{ '--card-accent': item.accent } as React.CSSProperties}
            onClick={() => onOpen(item.id)}
          >
            <span className="gallery-card-icon">
              <Icon size={21} strokeWidth={1.8} />
            </span>
            <strong>{t(item.label)}</strong>
            <span className="gallery-card-title">{t(item.title)}</span>
            <p>{t(item.description)}</p>
            <ArrowUpRight className="gallery-card-arrow" size={16} />
          </button>
        );
      })}
    </div>
  );
  const intro = (
    <div className="gallery-intro">
      <h1>{t('探索 Agent')}</h1>
      <p>{t('从四个实验体验中选择一个，开始对话。')}</p>
    </div>
  );
  if (desk)
    return (
      <main className="workspace main-workspace desk-workspace gallery-home" id="experience-panel">
        <DeskHeader
          onGallery={onBack}
          galleryActive
          openHelp={desk.openHelp}
          onDeveloper={desk.onDeveloper}
          onLang={onLang}
        />
        <div className="workspace-content">
          <section className="gallery-panel">
            {intro}
            {cards}
          </section>
        </div>
      </main>
    );
  return (
    <main className="gallery-page" id="experience-panel">
      {onHistory ? (
        <header className="workspace-header mobile-desk-toolbar">
          <button type="button" className="mobile-history" aria-label={t('会话记录')} title={t('会话记录')} onClick={onHistory}>
            <PanelLeft size={20} />
          </button>
          <button type="button" className="mobile-pill on" aria-pressed onClick={onBack} title={t('返回')}>
            <LayoutGrid size={17} />
            <span>Gallery</span>
          </button>
        </header>
      ) : (
      <header className="workspace-header">
        <div className="breadcrumb">
          <button className="back-button" onClick={onBack}>
            <ArrowLeft size={15} />
            {t('返回')}
          </button>
          <strong>Agent Gallery</strong>
        </div>
        <div className="workspace-actions">
          <LangSwitch onChange={onLang} />
        </div>
      </header>
      )}
      <div className="gallery-content">
        {intro}
        {cards}
      </div>
    </main>
  );
}
