import { useEffect, useState } from 'react';
import {
  Check,
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudSnow,
  Info,
  LoaderCircle,
  Pause,
  Play,
  Sun,
  Droplets,
  Compass,
  Wind,
} from 'lucide-react';

import { cardText } from './cardFields';

import { weatherText } from './weatherFields';

const weatherEffects = [
  { effect: 'storm', art: 'thunderstorms-rain', pattern: /雷|thunder|storm/i, icon: CloudLightning },
  { effect: 'snow', art: 'snow', pattern: /雪|冰雹|snow|sleet|hail/i, icon: CloudSnow },
  { effect: 'rain', art: 'rain', pattern: /雨|rain|drizzle|showers/i, icon: CloudDrizzle },
  { effect: 'fog', art: 'fog', pattern: /雾|霾|fog|haze|mist/i, icon: CloudFog },
  { effect: 'cloud', art: 'partly-cloudy-day', pattern: /云|阴|cloud|overcast/i, icon: Cloud },
  { effect: 'sun', art: 'clear-day', pattern: /晴|sun|clear/i, icon: Sun },
];

/** 天气状态驱动图形和动效，预报与实况字段均可显示。 */
export function WeatherCard({
  data,
  title,
  en,
}: {
  en: boolean;
  data: Record<string, unknown>;
  title: string;
}) {
  const field = (...keys: string[]) => keys.map((key) => weatherText(data[key])).find(Boolean) ?? '';
  const day = field('desc', 'description', 'condition', 'weather', 'text', 'summary');
  const night = field('night');
  const condition = night && night !== day ? [day, night].filter(Boolean).join(' → ') : day;
  const hint = field('condition', 'weather', 'kind', 'icon');
  const weather = weatherEffects.find(({ pattern }) => pattern.test(condition + hint));
  const Icon = weather?.icon ?? Wind;
  let art = weather?.art ?? 'overcast';
  const hour = Number(field('date').slice(11, 13) || NaN);
  if (hint === 'clear' || (/^(晴|Clear)$/.test(day) && (hour >= 19 || hour < 6))) art = 'clear-night';
  else if (/阴|overcast/i.test(hint)) art = 'overcast';
  else if (/阵雨|showers/i.test(hint)) art = 'partly-cloudy-day-rain';
  else if (/大风|wind/i.test(hint)) art = 'wind';
  const temperatureField = (...keys: string[]) => {
    const value = field(...keys);
    return /^[+-]?(?:\d+\.?\d*|\.\d+)\s*(?:°[CF]?|℃|℉)?$/i.test(value) ? value : '';
  };
  const temperature = temperatureField('temp', 'temperature', 'current', 'now');
  const low = temperatureField('low', 'min', 'temp_min', 'tempMin', 'low_temp');
  const high = temperatureField('high', 'max', 'temp_max', 'tempMax', 'high_temp');
  const unit = (cardText(data, 'unit') || '°').replace('℃', '°C').replace('℉', '°F');
  const formatTemp = (value: string) => (/°|℃|℉/.test(value) ? value : value + unit);
  let range = '';
  if (low && high) {
    range = [low, high].map(formatTemp).join(' – ');
  } else if (low || high) {
    let label = high ? (en ? 'High' : '最高') : en ? 'Low' : '最低';
    if (data.period === 'day') label = en ? 'Day' : '白天';
    if (data.period === 'night') label = en ? 'Night' : '夜间';
    range = label + ' ' + formatTemp(low || high);
  }
  const humidity = field('humidity').replace(/%$/, '').trim();
  const humidityValue =
    humidity && Number(humidity) >= 0 && Number(humidity) <= 100 ? humidity + '%' : '';
  const city = cardText(data, 'city', 'location', 'place');
  const date = cardText(data, 'dateLabel', 'date');
  const metadata = [city, date].filter((part) => part && !title.includes(part)).join(' · ');
  const metrics = [
    {
      label: en ? 'Humidity' : '湿度',
      value: humidityValue,
      Icon: Droplets,
    },
    {
      label: en ? 'Wind direction' : '风向',
      value: field('windDirection', 'wind_direction', 'wind', 'wind_desc'),
      Icon: Compass,
    },
    {
      label: field('maxWindKph') ? (en ? 'Max wind' : '最大风速') : en ? 'Wind speed' : '风速',
      value: field('windKph', 'maxWindKph') && field('windKph', 'maxWindKph') + ' km/h',
      Icon: Wind,
    },
    { label: en ? 'Wind force' : '风力', value: field('windPower', 'wind_power'), Icon: Wind },
  ].filter(({ value }) => value);
  const showIcon = !!weather || art === 'wind';
  return (
    <div className="dc-weather" data-weather={weather?.effect}>
      <div className="dc-weather-report">
        <div style={{ minWidth: 0 }}>
          {metadata && <p className="dc-weather-date">{metadata}</p>}
          {(temperature || range) && (
            <p className="dc-temperature" data-range={!temperature || undefined}>
              {temperature ? formatTemp(temperature) : range}
            </p>
          )}
          {condition && <p className="dc-weather-condition">{condition}</p>}
          {temperature && range && <p className="dc-weather-range">{range}</p>}
        </div>
        {showIcon && (
          <div
            role="img"
            aria-label={condition || (en ? 'Weather' : '天气')}
            data-weather={weather?.effect ?? 'wind'}
            className="dc-card-weather"
          >
            <img alt="" src={'/weather/' + art + '.svg'} />
            <Icon aria-hidden="true" strokeWidth={1.25} />
          </div>
        )}
      </div>
      {metrics.length > 0 && (
        <dl className="dc-weather-metrics">
          {metrics.map(({ label, value, Icon: MetricIcon }) => (
            <div key={label}>
              <dt>
                <MetricIcon aria-hidden="true" size={13} />
                {label}
              </dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

function Wave() {
  return (
    <span className="dc-soundwave" aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}

const animationIcons = {
  pulse: CirclePulse,
  wave: Wave,
  spinner: LoaderCircle,
  success: Check,
  thinking: ThinkingDots,
};

const clockAliases = new Set([
  'clock',
  'analog-clock',
  'analog-clock-animation',
  'clock-animation',
  'clock-hand',
  'clock-hands',
  'clock-hand-animation',
  'clock-hands-animation',
  'clock-face',
  'svg-clock',
  '时钟',
  '时钟动画',
  '时钟指针',
  '时钟指针动画',
]);

const clockTicks = Array.from({ length: 12 }, (_, index) => index * 30);

function ClockFace({ en, label }: { en: boolean; label: string }) {
  const [paused, setPaused] = useState(false);
  const [timestamp, setTimestamp] = useState(() => Date.now());
  useEffect(() => {
    if (paused) return;

    const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    let timer: number | undefined;
    function schedule() {
      window.clearTimeout(timer);
      if (!motion?.matches) timer = window.setTimeout(tick, 1000 - (Date.now() % 1000));
    }
    function tick() {
      setTimestamp(Date.now());
      schedule();
    }

    schedule();
    motion?.addEventListener?.('change', schedule);
    return () => {
      window.clearTimeout(timer);
      motion?.removeEventListener?.('change', schedule);
    };
  }, [paused]);

  const time = new Date(timestamp);
  const seconds = time.getSeconds();
  const minutes = time.getMinutes() + seconds / 60;
  const hours = (time.getHours() % 12) + minutes / 60;
  const displayedTime = time.toLocaleTimeString(en ? 'en' : 'zh-CN');

  return (
    <>
      <div
        role="img"
        aria-label={label}
        aria-description={displayedTime}
        data-motion="clock"
        className="dc-card-motion"
      >
        <svg className="dc-clock" viewBox="0 0 120 120" aria-hidden="true">
          <circle className="dc-clock-dial" cx="60" cy="60" r="55" />
          {clockTicks.map((angle) => (
            <line
              key={angle}
              x1="60"
              y1="12"
              x2="60"
              y2={angle % 90 === 0 ? '21' : '16'}
              transform={`rotate(${angle} 60 60)`}
              className="dc-clock-tick"
            />
          ))}
          <line
            data-clock-hand="hour"
            x1="60"
            y1="60"
            x2="60"
            y2="34"
            transform={`rotate(${hours * 30} 60 60)`}
          />
          <line
            data-clock-hand="minute"
            x1="60"
            y1="60"
            x2="60"
            y2="23"
            transform={`rotate(${minutes * 6} 60 60)`}
          />
          <line
            data-clock-hand="second"
            x1="60"
            y1="69"
            x2="60"
            y2="17"
            transform={`rotate(${seconds * 6} 60 60)`}
          />
          <circle className="dc-clock-hub" cx="60" cy="60" r="3" />
        </svg>
      </div>
      <div className="dc-clock-controls">
        <button
          type="button"
          onClick={() => {
            if (paused) setTimestamp(Date.now());
            setPaused(!paused);
          }}
        >
          {paused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}
          {paused ? (en ? 'Resume' : '继续') : en ? 'Pause' : '暂停'}
        </button>
      </div>
      <div className="dc-clock-static-controls">
        <time dateTime={time.toISOString()}>{displayedTime}</time>
        <button type="button" onClick={() => setTimestamp(Date.now())}>
          {en ? 'Refresh' : '刷新'}
        </button>
      </div>
    </>
  );
}

function CirclePulse() {
  return <span className="dc-card-pulse" />;
}

function ThinkingDots() {
  return (
    <span className="dc-card-thinking">
      <i />
      <i />
      <i />
    </span>
  );
}

/** 播放白名单中的内置动画；未识别的类型显示说明。 */
export function AnimationCard({
  data,
  title,
  en,
}: {
  en: boolean;
  data: Record<string, unknown>;
  title: string;
}) {
  const kind = cardText(data, 'kind');
  const requested = (
    cardText(data, 'animation', 'name', 'style', 'variant') || (kind === 'animation' ? '' : kind)
  )
    .toLowerCase()
    .replace(/[\s_-]+/g, '-');
  const preset = Object.prototype.hasOwnProperty.call(animationIcons, requested)
    ? (requested as keyof typeof animationIcons)
    : undefined;
  // 仅在缺少动画名称时从旧卡片标题识别时钟，明确给出的未知类型仍须提示。
  const legacyClock =
    !requested &&
    clockAliases.has(
      title
        .trim()
        .toLowerCase()
        .replace(/[\s_-]+/g, '-'),
    );
  const clock = clockAliases.has(requested) || legacyClock;
  const Icon = preset ? animationIcons[preset] : undefined;
  const caption = cardText(data, 'caption', 'text', 'message', 'description', 'body', 'content');
  let preview;
  if (clock) {
    preview = <ClockFace en={en} label={caption || (en ? 'Clock' : '时钟')} />;
  } else if (Icon) {
    preview = (
      <div
        role="img"
        aria-label={caption || (en ? 'Animation' : '动画')}
        data-motion={preset}
        className="dc-card-motion"
      >
        <Icon />
      </div>
    );
  } else {
    preview = (
      <p className="dc-animation-unavailable" role="status">
        <Info size={16} aria-hidden="true" />
        {en ? 'Unsupported animation' : '暂不支持这种动画'}
      </p>
    );
  }
  return (
    <figure className="dc-animation">
      {preview}
      {caption && caption !== title && <figcaption>{caption}</figcaption>}
    </figure>
  );
}
