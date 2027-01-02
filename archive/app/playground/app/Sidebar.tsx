import {
  ArrowUpRight,
  Camera,
  ChevronLeft,
  ChevronRight,
  Monitor,
  PanelLeftOpen,
  Plus,
  Wrench,
} from 'lucide-react';
import type { SessionRecord } from './SessionArchive';
import { galleryCases } from './registry';
import logo from '../shared/assets/minicpm-o5-logo.png';
import { DesignIcon } from '../shared/ui/DesignIcon';
import { IconButton } from '../shared/ui/controls';
import { t, useLang } from '../shared/i18n';

export function Sidebar({
  collapsed,
  onCollapse,
  onNew,
  sessions,
  active,
  onOpen,
}: {
  collapsed: boolean;
  onCollapse?: () => void;
  onNew: () => void;
  sessions: SessionRecord[];
  active: string | null;
  onOpen: (id: string) => void;
}) {
  useLang();
  // 左上角的标志：展开时是带名字的横版 MiniCPM-o 5.5，收起时只留左边的方形图标（同一张图裁出来）。
  return (
    <aside className={`sidebar ${collapsed ? 'collapsed' : ''}`}>
      <div className="sidebar-top">
        <div className="brand" aria-label="MiniCPM-o 5.5">
          <img className="brand-logo" src={logo} alt="" />
          <img className="brand-mark" src={logo} alt="" />
        </div>
        {/* 新版设计稿暂不显示收起导航按钮（窄屏仍会自动收起）。
        {onCollapse && (
          <IconButton label={collapsed ? t('展开导航') : t('收起导航')} onClick={onCollapse}>
            {collapsed ? <PanelLeftOpen size={17} /> : <ChevronLeft size={17} />}
          </IconButton>
        )}
        */}
      </div>
      <button className="new-session" onClick={onNew} title={t('新对话')}>
        <Plus size={20} strokeWidth={2.4} />
        <span>{t('新对话')}</span>
      </button>
      <div className="nav-scroll" aria-label={t('会话记录')}>
        <div className="nav-group-label">
          <span className="nav-group-text">{t('会话记录')}</span>
          {/* 展开时：标题右边的「<」把会话记录栏向左收起 */}
          {onCollapse && !collapsed && (
            <button type="button" className="nav-toggle nav-collapse" aria-label={t('收起会话记录')} title={t('收起会话记录')} onClick={onCollapse}>
              <ChevronLeft size={18} />
            </button>
          )}
        </div>
        {sessions.length ? (
          sessions.map((item) => {
            const name = item.title || t('会话 {n}', { n: item.number });
            // 会话记录在每个页面都列出全部会话；Gallery 里的会话前面标上是哪个 Agent。
            const agent = item.agentId && galleryCases.find((c) => c.id === item.agentId);
            const agentLabel = agent ? t(agent.label) : '';
            // 收起时每项变窄变高：名字一行（放不下就省略号），下面一行是工具 / 摄像头 / 进行中的标记。
            return (
              <button
                key={item.id}
                className={`session-item ${item.id === active ? 'selected' : ''}`}
                onClick={() => onOpen(item.id)}
                title={`${agentLabel ? `${agentLabel} · ` : ''}${name} · ${item.live ? t('进行中') : t('查看这段会话')}`}
              >
                {agentLabel && !collapsed && <span className="session-agent">{agentLabel}</span>}
                <span className="session-name">{name}</span>
                {/* 新版设计稿暂不显示工具 / 摄像头 / 进行中的标记。
                <span className="session-marks">
                  {item.tools && <Wrench size={13} aria-label={t('开了工具')} />}
                  {item.camera &&
                    (item.screen ? (
                      <Monitor size={13} aria-label={t('共享了屏幕')} />
                    ) : (
                      <Camera size={13} aria-label={t('开了摄像头')} />
                    ))}
                  {item.live && <i className="session-live" aria-label={t('进行中')} />}
                </span>
                */}
              </button>
            );
          })
        ) : (
          <p className="session-empty">{t('本次打开网页期间的会话会列在这里，刷新后清空。')}</p>
        )}
      </div>
      {/* 新版设计稿暂不显示侧栏底部的「项目与文档」和署名。
      <div className="sidebar-footer">
        <a
          className="docs-link"
          href="https://github.com/OpenBMB/MiniCPM-o"
          target="_blank"
          rel="noreferrer"
        >
          <DesignIcon name="document" size={18} />
          <span>{t('项目与文档')}</span>
          <ArrowUpRight size={12} />
        </a>
        <div className="sidebar-bottom">
          <span>{t('OpenBMB × 面壁智能')}</span>
        </div>
      </div>
      */}
      {/* 收起时：底部右侧的「>」把会话记录栏向右展开 */}
      {onCollapse && collapsed && (
        <button type="button" className="nav-toggle nav-expand" aria-label={t('展开会话记录')} title={t('展开会话记录')} onClick={onCollapse}>
          <ChevronRight size={18} />
        </button>
      )}
    </aside>
  );
}
