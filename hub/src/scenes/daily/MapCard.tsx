import { request } from './tools';
import { useEffect, useRef, useState } from 'react';
import { Bike, BusFront, CarFront, Footprints, Minus, Plus, Scan, Navigation } from 'lucide-react';
import { disambiguateLabels } from './cardFields';
import { type Data, str, list } from './data';
import { wgs84ToGcj02 } from './mcpCoords';
import './mapCard.css';

function project(p: Data) {
  const { latitude, longitude } = wgs84ToGcj02(Number(p.latitude), Number(p.longitude));
  return [
    (longitude + 180) / 360,
    (1 - Math.asinh(Math.tan((Math.min(85, Math.max(-85, latitude)) * Math.PI) / 180)) / Math.PI) / 2,
  ];
}
function valid(p: Data) {
  return Math.abs(Number(p.latitude)) <= 90 && Math.abs(Number(p.longitude)) <= 180;
}

function measure(value: unknown, en: boolean, time = false) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return '';
  const large = n >= (time ? 3600 : 1000);
  const unit = time ? (large ? 'hour' : 'minute') : large ? 'kilometer' : 'meter';
  return new Intl.NumberFormat(en ? 'en' : 'zh-CN', {
    style: 'unit',
    unit,
    maximumFractionDigits: large ? 1 : 0,
  }).format(time ? Math.max(1, n / 60) / (large ? 60 : 1) : n / (large ? 1000 : 1));
}

function MapSurface({
  markers,
  route,
  title,
  en,
  selected,
  select,
}: {
  markers: Data[];
  route?: Data;
  title: string;
  en: boolean;
  selected?: number;
  select: (i?: number) => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [[w, h], resize] = useState([0, 0]);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      resize([Math.min(1024, Math.round(width)), Math.min(1024, Math.round(height))]);
    });
    observer.observe(frame.current!);
    return () => observer.disconnect();
  }, []);
  const path = list(route?.path).slice(0, 2000).filter(valid).map(project);
  const points = markers.map(project);
  const all = points.concat(path);
  const xs = all.map((p) => p[0]),
    ys = all.map((p) => p[1]);
  const x0 = Math.min(...xs),
    x1 = Math.max(...xs),
    y0 = Math.min(...ys),
    y1 = Math.max(...ys);
  const [view, setView] = useState<{ center: number[]; zoom: number }>();
  const zoom =
    view?.zoom ??
    Math.max(
      2,
      Math.min(
        15,
        Math.floor(
          Math.log2(Math.min(Math.max(32, w - 75) / (x1 - x0), Math.max(32, h - 154) / (y1 - y0)) / 256),
        ),
      ),
    );
  const scale = 256 * 2 ** zoom;
  const center =
    view?.center ?? (selected == null ? [(x1 + x0) / 2, (y1 + y0) / 2 - 30 / scale] : points[selected]);
  const screen = ([x, y]: number[]) => [
    (x - center[0]) * scale + w / 2,
    (y - center[1]) * scale + h / 2,
  ];
  const drag = useRef<number[]>([]);
  const location =
    (center[0] * 360 - 180).toFixed(6) +
    ',' +
    ((Math.atan(Math.sinh(Math.PI * (1 - 2 * center[1]))) * 180) / Math.PI).toFixed(6);
  const [image, setImage] = useState<{ src: string; key: string }>();
  const key = [location, zoom, w, h].join('/');
  useEffect(() => {
    if (!w || !h) return;
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const data = await request(
          'maps_static_map',
          { location, zoom, scale: 1, size: w + '*' + h },
          abort.signal,
        );
        if (!abort.signal.aborted)
          setImage({ key, src: 'data:' + data.mimeType + ';base64,' + data.data });
      } catch {
        if (!abort.signal.aborted) setImage({ key, src: '' });
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [key, location, zoom, w, h]);
  const line = (path.length > 1 ? path : points).map((p) => screen(p).join(',')).join(' ');
  const approximate = !!route && path.length < 2;
  const source = en ? 'AMap' : '高德地图';
  return (
    <div className="dc-map-frame">
      <div ref={frame} role="region" aria-label={title || source} className="dc-route-map">
        {!!w && !!h && (
          <>
            <svg
              viewBox={'0 0 ' + w + ' ' + h}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                drag.current = [e.clientX, e.clientY, ...center];
              }}
              onPointerMove={(e) => {
                if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                const [x, y, cx, cy] = drag.current;
                setView({
                  zoom,
                  center: [
                    Math.max(0, Math.min(1, cx - (e.clientX - x) / scale)),
                    Math.max(0, Math.min(1, cy - (e.clientY - y) / scale)),
                  ],
                });
              }}
            >
              {image?.key === key && image.src && <image href={image.src} width={w} height={h} />}
              {route &&
                ['casing', 'path'].map((kind, i) => (
                  <polyline
                    key={kind}
                    className={'dc-route-' + kind + (approximate ? ' is-approximate' : '')}
                    points={line}
                    fill="none"
                    strokeWidth={i ? 5 : 8}
                    strokeLinejoin="round"
                  />
                ))}
            </svg>
            {points.map((point, i) => {
              const [x, y] = screen(point),
                name = str(markers[i].name);
              return (
                <button
                  key={i}
                  className={'dc-pin' + (selected === i ? ' is-selected' : '')}
                  aria-label={name}
                  aria-pressed={selected === i}
                  onClick={() => {
                    setView(undefined);
                    select(i === selected ? undefined : i);
                  }}
                  style={{ left: x, top: y }}
                >
                  <span className="dc-pin-inner">
                    <span className="dc-pin-dot">
                      <span className="dc-pin-num">{i + 1}</span>
                    </span>
                    {selected === i && <span className="dc-pin-tag">{name}</span>}
                  </span>
                </button>
              );
            })}
          </>
        )}
      </div>
      <div className="dc-map-title-chip">
        <h3 className="dc-map-title-text">{title}</h3>
        <span className="dc-map-title-source">{source}</span>
      </div>
      {(approximate || (image?.key === key && !image.src)) && (
        <span className="dc-map-status">
          {approximate ? (en ? 'Approximate route' : '路线示意') : en ? 'Schematic view' : '位置示意'}
        </span>
      )}
      <div className="dc-map-controls">
        <button
          aria-label={en ? 'Zoom in' : '放大'}
          disabled={zoom >= 17}
          onClick={() => setView({ center, zoom: zoom + 1 })}
        >
          <Plus />
        </button>
        <button
          aria-label={en ? 'Zoom out' : '缩小'}
          disabled={zoom <= 2}
          onClick={() => setView({ center, zoom: zoom - 1 })}
        >
          <Minus />
        </button>
        <button
          aria-label={en ? 'Fit map' : '重置地图'}
          onClick={() => {
            select();
            setView(undefined);
          }}
        >
          <Scan />
        </button>
      </div>
    </div>
  );
}

const modes = new Map([
  ['driving', { en: 'Driving', zh: '驾车', icon: CarFront }],
  ['cycling', { en: 'Cycling', zh: '骑行', icon: Bike }],
  ['walking', { en: 'Walking', zh: '步行', icon: Footprints }],
  ['transit', { en: 'Transit', zh: '公交', icon: BusFront }],
]);

export function MapCard({ card, title, en }: { card: Data; title: string; en: boolean }) {
  const markers = list(card.markers).filter(valid).slice(0, 10);
  const routes = list(card.routes).slice(0, 4);
  const [index, setIndex] = useState(0);
  const [selected, select] = useState<number>();
  const active = routes[index];
  const steps = Array.isArray(active?.steps) ? active.steps.map(str).filter(Boolean) : [];
  const labels = disambiguateLabels(
    routes.map((r) => str(r.title) || modes.get(str(r.mode))?.[en ? 'en' : 'zh'] || str(r.mode)),
  );
  const toggle = (i: number) => select(i === selected ? undefined : i);
  if (!markers.length) return <p>{en ? 'No coordinates' : '缺少坐标'}</p>;
  return (
    <div className="dc-itinerary" data-has-map>
      <MapSurface
        key={index + '-' + selected}
        {...{ markers, title, en, selected, select }}
        route={active}
      />
      <div className="dc-itinerary-panel">
        <div className="dc-itinerary-details" key={index}>
          <div className="dc-panel-header">
            <h3 className="dc-panel-title">
              {active ? (en ? 'Route stops' : '沿途地点') : en ? 'Nearby places' : '附近地点'}
            </h3>
            <span className="dc-panel-count">
              {markers.length}
              {en ? ' places' : ' 个地点'}
            </span>
          </div>
          {routes.length > 1 && (
            <div className="dc-mode-pills">
              {routes.map((r, i) => {
                const Icon = modes.get(str(r.mode))?.icon ?? Navigation;
                return (
                  <button
                    key={i}
                    className="dc-mode-pill"
                    aria-pressed={i === index}
                    onClick={() => {
                      select(undefined);
                      setIndex(i);
                    }}
                  >
                    <Icon size={14} />
                    <span className="dc-mode-pill-label">{labels[i]}</span>
                    <span className="dc-mode-pill-meta">
                      {[measure(r.durationSeconds, en, true), measure(r.distanceMeters, en)]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
          {active && (
            <div className="dc-route-inline-summary">
              {[
                labels[index],
                measure(active.distanceMeters, en),
                measure(active.durationSeconds, en, true),
              ]
                .filter(Boolean)
                .join(' · ')}
            </div>
          )}
          <ol className="dc-stops">
            {markers.map((m, i) => (
              <li key={i}>
                <button className="dc-stop" aria-pressed={selected === i} onClick={() => toggle(i)}>
                  <span className="dc-stop-layout">
                    <span className="dc-stop-number">{i + 1}</span>
                    <span className="dc-stop-copy">
                      <strong>{str(m.name)}</strong>
                      {!!str(m.address) && <small>{str(m.address)}</small>}
                    </span>
                    {m.distanceMeters != null && (
                      <small className="dc-stop-distance">{measure(m.distanceMeters, en)}</small>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ol>
          {steps.length > 0 && (
            <details className="dc-steps-box" open={steps.length <= 5}>
              <summary className="dc-steps-summary">
                {en ? 'Directions' : '路线详情'} · {steps.length}
              </summary>
              <ol className="dc-steps-list">
                {steps.map((step, i) => (
                  <li key={i}>
                    <span className="dc-step-idx">{i + 1}</span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
            </details>
          )}
        </div>
      </div>
    </div>
  );
}
