import { useRef, useEffect, createElement } from 'react';
import {
  ChartNoAxesColumn,
  CircleCheck,
  CircleHelp,
  CircleX,
  Info,
  List,
  ListChecks,
  NotepadText,
  TriangleAlert,
  Trophy,
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react';
import { CardRows, CustomDetails, ScoreDetails, StatDetails } from './CardDetails';
import { AnimationCard, WeatherCard } from './CardMotion';
import { MapCard } from './MapCard';
import { cardText, disambiguateLabels } from './cardFields';
import { type Data, str } from './data';
import './cardContent.css';
import './cards.css';

const headingIcons = new Map([
  ['stat', ChartNoAxesColumn],
  ['list', List],
  ['choice', ListChecks],
  ['custom', NotepadText],
  ['score', Trophy],
]);
const hintIcons = new Map([
  ['success', CircleCheck],
  ['warning', TriangleAlert],
  ['danger', CircleX],
  ['brand', CircleHelp],
]);

function titleOf(data: Data) {
  const type = str(data.type);
  return (
    (type === 'choice' && cardText(data, 'prompt')) ||
    cardText(
      data,
      'title',
      'heading',
      'question',
      'prompt',
      'city',
      'label',
      ...(type === 'animation' ? [] : ['name']),
      'league',
      'competition',
      'match',
    )
  );
}
function Content({ data, en }: { data: Data; en: boolean }) {
  const type = str(data.type);
  const title = titleOf(data);
  const glyph = type === 'emoji' ? cardText(data, 'emoji', 'icon', 'glyph', 'symbol', 'content') : '';
  const description = cardText(
    data,
    'caption',
    'body',
    'text',
    'content',
    'description',
    'message',
    'desc',
    'detail',
    'subtitle',
    'note',
    'summary',
  );
  const tone = cardText(data, 'tone');
  const symbol = type === 'custom' && cardText(data, 'emoji', 'icon', 'glyph', 'symbol');
  const Icon = type === 'hint' ? (hintIcons.get(tone) ?? Info) : headingIcons.get(type);
  const showNote =
    description &&
    description !== title &&
    description !== glyph &&
    !['animation', 'weather', 'stat', 'custom'].includes(type);
  return (
    <article className="result dc-result" data-type={type} data-tone={tone || undefined}>
      {(title || symbol) && type !== 'map' && (
        <header className="dc-result-heading">
          <div className="dc-result-title">
            {symbol ? (
              <span className="dc-title-emoji">{symbol}</span>
            ) : (
              Icon && createElement(Icon, { 'aria-hidden': true, size: 18, strokeWidth: 1.8 })
            )}
            {title && <h3>{title}</h3>}
          </div>
        </header>
      )}

      {type === 'map' && <MapCard card={data} title={title} en={en} />}
      {type === 'weather' && <WeatherCard data={data} en={en} title={title} />}
      {type === 'animation' && <AnimationCard data={data} en={en} title={title} />}
      {glyph && <div className="dc-emoji">{glyph}</div>}
      {type === 'score' && <ScoreDetails data={data} en={en} />}
      {type === 'stat' && <StatDetails data={data} />}
      {type === 'choice' && <CardRows data={data} en={en} choice />}
      {type === 'list' && <CardRows data={data} en={en} />}
      {type === 'custom' && <CustomDetails data={data} />}
      {showNote && <p className="dc-result-note">{description}</p>}
    </article>
  );
}

const labels: Record<string, string> = {
  map: '地图',
  weather: '天气',
  hint: '提示',
  choice: '选项',
  score: '比分',
  animation: '动画',
  emoji: '表情',
  list: '清单',
  stat: '统计',
  custom: '卡片',
};

export function Result({
  cards,
  index,
  en,
  select,
  close,
}: {
  cards: Data[];
  index: number;
  en: boolean;
  select: (i: number) => void;
  close: () => void;
}) {
  const current = cards[index],
    type = str(current.type);
  const titles = disambiguateLabels(
    cards.map((c) => {
      const kind = str(c.type);
      return (
        [titleOf(c), kind === 'weather' && str(c.dateLabel)].filter(Boolean).join(' · ') ||
        (en ? kind[0]?.toUpperCase() + kind.slice(1) : labels[kind])
      );
    }),
  );
  const active = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [index]);
  const multiple = cards.length > 1;
  return (
    <section className="dc-board" aria-label={en ? 'Results' : '工具结果'}>
      {multiple && (
        <div className="dc-tick-rail">
          {titles.map((title, i) => (
            <button
              key={i}
              aria-label={title}
              title={title}
              aria-pressed={i === index}
              onClick={() => select(i)}
            >
              <span />
            </button>
          ))}
        </div>
      )}
      <div className="dc-floating-card" data-kind={type}>
        <button
          className="dc-floating-close-corner"
          aria-label={en ? 'Close' : '关闭卡片'}
          onClick={close}
        >
          <X />
        </button>
        <div key={index} className="dc-floating-card-inner dc-card-focus">
          <Content data={current} en={en} />
        </div>
      </div>
      {multiple && (
        <nav className="dc-pager">
          <button
            aria-label={en ? 'Previous card' : '上一张卡片'}
            onClick={() => select((index + cards.length - 1) % cards.length)}
          >
            <ChevronLeft />
          </button>
          <div className="dc-card-pills">
            {titles.map((title, i) => (
              <button
                key={i}
                ref={index === i ? active : null}
                className="dc-switch-card"
                aria-pressed={i === index}
                title={title}
                onClick={() => select(i)}
              >
                <span className="dc-switch-card-label">{title}</span>
              </button>
            ))}
          </div>
          <button
            aria-label={en ? 'Next card' : '下一张卡片'}
            onClick={() => select((index + 1) % cards.length)}
          >
            <ChevronRight />
          </button>
        </nav>
      )}
    </section>
  );
}
