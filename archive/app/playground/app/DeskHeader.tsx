import { ChevronRight, Info, LayoutGrid } from 'lucide-react';
import type { ReactNode } from 'react';
import { LangSwitch } from '../shared/ui/LangSwitch';
import type { Lang } from '../shared/i18n';
import { t } from '../shared/i18n';

/**
 * 电脑版顶栏（新版设计稿）：左边 Agent Gallery 入口，右边「使用说明 · 高级选项 · 中/EN」。
 * 主入口和 Agent Gallery 页共用这一条，切换页面时顶栏保持不动，只换下面的内容。
 */
export function DeskHeader({
  onGallery,
  galleryActive = false,
  openHelp,
  developer = false,
  onDeveloper,
  onLang,
  cadenceBoard,
}: {
  onGallery?: () => void;
  /** 当前就在 Agent Gallery 页：按钮显示为按下状态，再点一次收起 Gallery、回到对话页（onGallery 传回主入口）。 */
  galleryActive?: boolean;
  openHelp: () => void;
  developer?: boolean;
  onDeveloper: () => void;
  onLang: (next: Lang) => void;
  cadenceBoard?: ReactNode;
}) {
  return (
    <header className="workspace-header desk-header">
      {onGallery && (
        <button
          type="button"
          className="desk-gallery"
          onClick={onGallery}
          aria-pressed={galleryActive}
          title={galleryActive ? t('收起 Agent Gallery，回到对话') : t('看看更多玩法')}
        >
          <LayoutGrid size={15} className="desk-gallery-icon" />
          <span>Agent Gallery</span>
          <ChevronRight size={14} className="desk-gallery-arrow" />
        </button>
      )}
      <div className="workspace-actions">
        {cadenceBoard}
        <button className="desk-header-button" aria-label={t('使用说明')} onClick={openHelp}>
          <Info size={15} />
          <span>{t('使用说明')}</span>
        </button>
        <button
          className={`desk-header-button ${developer ? 'pressed' : ''}`}
          onClick={onDeveloper}
          aria-expanded={developer}
          aria-label={t('高级选项')}
          title={t('高级选项')}
        >
          <LayoutGrid size={15} />
          <span>{t('高级选项')}</span>
        </button>
        <LangSwitch onChange={onLang} />
      </div>
    </header>
  );
}
