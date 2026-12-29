import { t } from '../i18n';

export interface SessionHealth {
  level: 'warning' | 'critical';
  text: string;
  detail: string;
}

/** 回复是否跟得上、播放有没有断：从会话指标里挑最要紧的一条，没问题返回 null。高级选项「本次会话信息」里显示。 */
export function sessionHealth(metrics: Record<string, any>): SessionHealth | null {
  const unitLag = Number(metrics.unit_lag);
  const lastGapMs = Number(metrics.last_gap_ms);
  if (Number.isInteger(unitLag) && unitLag >= 3)
    return { level: 'critical', text: t('回复滞后 {n} Unit', { n: unitLag }), detail: t('可能是网络或服务端处理延迟。') };
  if (Number.isFinite(lastGapMs) && lastGapMs >= 500)
    return { level: 'critical', text: t('音频断裂 {n} ms', { n: Math.round(lastGapMs) }), detail: t('播放缓冲曾经耗尽。') };
  if (Number.isInteger(unitLag) && unitLag >= 2)
    return { level: 'warning', text: t('回复稍有滞后 {n} Unit', { n: unitLag }), detail: t('正在观察响应是否追上。') };
  if (Number.isFinite(lastGapMs) && lastGapMs > 10)
    return { level: 'warning', text: t('检测到音频间隔 {n} ms', { n: Math.round(lastGapMs) }), detail: t('这是播放侧观测到的间隔。') };
  return null;
}
