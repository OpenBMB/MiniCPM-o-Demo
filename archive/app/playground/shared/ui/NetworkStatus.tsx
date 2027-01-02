import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { SignalHigh, SignalLow, SignalMedium, SignalZero, X } from 'lucide-react';
import { t } from '../i18n';
import { NetworkProbe, type NetworkProbeSnapshot, type NetworkQuality } from '../network/probe';
import { CONFIGURED_SPEED_PROBE_URL } from '../network/config';

const qualityText = (quality: NetworkQuality) =>
  ({
    checking: t('检测中'),
    good: t('网络良好'),
    fair: t('网络波动'),
    poor: t('网络异常'),
  })[quality];

function QualityIcon({ quality }: { quality: NetworkQuality }) {
  const props = { size: 16, strokeWidth: 2 };
  if (quality === 'good') return <SignalHigh {...props} />;
  if (quality === 'fair') return <SignalMedium {...props} />;
  if (quality === 'poor') return <SignalLow {...props} />;
  return <SignalZero {...props} />;
}

function milliseconds(value: number | null) {
  return value === null ? '—' : `${value < 10 ? value.toFixed(1) : Math.round(value)} ms`;
}

function secondsAgo(value: number | null) {
  if (value === null) return t('尚无成功样本');
  const seconds = Math.max(0, Math.round((Date.now() - value) / 1_000));
  return seconds < 1 ? t('刚刚') : t('{n} 秒前', { n: seconds });
}

function ProbeChart({ snapshot }: { snapshot: NetworkProbeSnapshot }) {
  const samples = snapshot.samples.slice(-60);
  return (
    <div className="network-probe-chart" aria-label={t('最近一分钟网络往返时间')}>
      {Array.from({ length: Math.max(0, 60 - samples.length) }, (_, index) => (
        <i className="empty" key={`empty-${index}`} />
      ))}
      {samples.map((sample, index) => {
        const height =
          sample.rttMs === null
            ? 4
            : Math.max(5, Math.min(30, 5 + Math.log2(sample.rttMs + 1) * 2));
        return (
          <i
            className={sample.rttMs === null ? 'lost' : snapshot.quality}
            key={`${sample.at}-${index}`}
            style={{ height }}
            title={sample.rttMs === null ? t('丢包或超时') : milliseconds(sample.rttMs)}
          />
        );
      })}
    </div>
  );
}

export function NetworkStatus({ url, surface = 'desktop' }: { url?: string; surface?: string }) {
  const effectiveUrl = url?.trim() || CONFIGURED_SPEED_PROBE_URL;
  return (
    <NetworkStatusProbe key={`${surface}:${effectiveUrl}`} url={effectiveUrl} surface={surface} />
  );
}

function NetworkStatusProbe({ url, surface }: { url: string; surface: string }) {
  const [probe] = useState(() => new NetworkProbe(url, surface));
  const snapshot = useSyncExternalStore(probe.subscribe, probe.getSnapshot, probe.getSnapshot);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const visibility = () => probe.setVisible(document.visibilityState === 'visible');
    const online = () => probe.setOnline(true);
    const offline = () => probe.setOnline(false);
    const pageHide = () => probe.setVisible(false);
    const pageShow = (event: PageTransitionEvent) => {
      if (event.persisted) probe.setVisible(true);
    };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    window.addEventListener('pagehide', pageHide);
    window.addEventListener('pageshow', pageShow);
    probe.setOnline(navigator.onLine);
    probe.start();
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offline);
      window.removeEventListener('pagehide', pageHide);
      window.removeEventListener('pageshow', pageShow);
      probe.stop();
    };
  }, [probe]);

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  const label = qualityText(snapshot.quality);
  return (
    <div className={`network-status ${snapshot.quality}`} ref={root}>
      <button
        type="button"
        className="network-status-trigger"
        aria-label={t('网络状态：{status}，点击查看最近统计', { status: label })}
        aria-expanded={open}
        aria-controls="network-probe-detail"
        onClick={() => setOpen((value) => !value)}
      >
        <QualityIcon quality={snapshot.quality} />
        <span>{label}</span>
      </button>
      {open && (
        <section
          className="network-probe-detail"
          id="network-probe-detail"
          role="dialog"
          aria-label={t('公网连接统计')}
        >
          <header>
            <div>
              <strong>{t('浏览器公网连接')}</strong>
              <p>{t('独立探针，不经过推理 API Gateway')}</p>
            </div>
            <button type="button" aria-label={t('关闭')} onClick={() => setOpen(false)}>
              <X size={15} />
            </button>
          </header>
          <div className="network-probe-summary">
            <span className={`network-probe-badge ${snapshot.quality}`}>
              <QualityIcon quality={snapshot.quality} />
              {label}
            </span>
            <span>{t('最后成功：{time}', { time: secondsAgo(snapshot.lastSuccessAt) })}</span>
          </div>
          <ProbeChart snapshot={snapshot} />
          <p className="network-probe-window">
            {t(
              '50 ms 内收到 pong 才算成功；颜色和 P50 按最近 10 次心跳；当前延迟取最近一次结果；图表显示最近 1 分钟',
            )}
          </p>
          <div className="network-probe-metrics">
            <div>
              <span>{t('最近 10 次')}</span>
              <strong>
                {snapshot.recentSuccesses}/{snapshot.recentSamples}
              </strong>
            </div>
            <div>
              <span>{t('成功率')}</span>
              <strong>{(snapshot.recentSuccessRate * 100).toFixed(0)}%</strong>
            </div>
            <div>
              <span>{t('最近 10 次延迟 P50')}</span>
              <strong>{milliseconds(snapshot.rttP50Ms)}</strong>
            </div>
            <div>
              <span>{t('当前延迟')}</span>
              <strong>{milliseconds(snapshot.currentRttMs)}</strong>
            </div>
            <div>
              <span>{t('连续失败')}</span>
              <strong>{snapshot.consecutiveLosses}</strong>
            </div>
            <div>
              <span>{t('重连')}</span>
              <strong>{snapshot.reconnectCount}</strong>
            </div>
          </div>
          <footer>
            <span title={snapshot.clientId}>
              {t('客户端 ID')}: {snapshot.clientId}
            </span>
            <span title={snapshot.probeUrl}>{snapshot.probeUrl.replace(/^wss?:\/\//, '')}</span>
          </footer>
          <p className="network-probe-note">
            {t(
              '这里只判断浏览器到公司独立公网探针的质量；若它持续正常而对话卡顿，问题更可能在推理服务或其后端链路。',
            )}
          </p>
        </section>
      )}
    </div>
  );
}
