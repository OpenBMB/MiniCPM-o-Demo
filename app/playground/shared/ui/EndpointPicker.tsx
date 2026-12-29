import type { CaseDefinition, SessionSettings, SessionView } from '../session/types';
import type { SessionController } from '../session/controller';
import { MINICPM_MODEL_ID } from '../session/options';
import { apiTarget } from '../session/urls';
import { t } from '../i18n';

interface ConnectionProps {
  definition: CaseDefinition;
  settings: SessionSettings;
  view: SessionView;
  controller: SessionController;
  onSettings: (patch: Partial<SessionSettings>) => void;
  openSettings: () => void;
}
export function EndpointPicker({ controller }: ConnectionProps) {
  return (
    <div className="endpoint-picker">
      <span className="endpoint-chip">
        <span className={`status-dot ${controller.busy ? 'connected' : ''}`} />
        <span>{MINICPM_MODEL_ID}</span>
      </span>
    </div>
  );
}
export function EndpointNotice({
  controller,
  settings,
  openSettings,
}: Pick<ConnectionProps, 'controller' | 'settings' | 'openSettings'>) {
  if (!controller.modelError) return null;
  let catalogUrl = '';
  try {
    const target = apiTarget(settings.apiBase);
    catalogUrl = `${target.base}${target.endpoint ? '/v1/info' : '/v1/models'}`;
  } catch {
    /* Incomplete address while typing. */
  }
  return (
    <div className="endpoint-notice" role="status">
      <span>{controller.modelError}</span>
      {catalogUrl && (
        <a href={catalogUrl} target="_blank" rel="noreferrer">
          {t('打开 API 服务')}
        </a>
      )}
      <button onClick={openSettings}>{t('连接设置')}</button>
    </div>
  );
}
