import { useState } from 'react';
import { Check, Copy, Star } from 'lucide-react';

import { obj as asObject } from './data';
import { safeUrl, cardItems, cardText, keyedCardItems } from './cardFields';

const labelFields = ['label', 'name', 'title', 'key', 'text'];
const customFields = new Set([
  'title',
  'type',
  'kind',
  'tone',
  'emoji',
  'icon',
  'glyph',
  'symbol',
  'card_id',
  'id',
  'color',
  'style',
  'lines',
  'rows',
  'items',
  'options',
  'list',
  'url',
  'text',
  'content',
  'message',
  'description',
  'heading',
  'question',
  'prompt',
  'city',
  'name',
  'label',
  'caption',
  'body',
  'desc',
  'detail',
  'subtitle',
  'note',
  'summary',
]);
const detailFields = ['subtitle', 'desc', 'description', 'detail', 'note', 'time', 'sub', 'info'];

/** 优先用异步剪贴板；非安全上下文回退到 execCommand，保证复制按钮始终可用。 */
async function writeClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    /* 非安全上下文或权限被拒时回退 */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

/** 自定义卡按正文行排版。样式和控制字段不能被当成键值行。 */
export function CustomDetails({ data }: { data: Record<string, unknown> }) {
  const items = cardItems(data, 'lines', 'items', 'rows', 'list', 'body', 'content', 'text', 'options');
  const lines = items
    .map((item) => cardText(item, 'text', 'content', 'title', 'label', 'value'))
    .filter(Boolean);
  if (!lines.length) {
    const body = cardText(
      data,
      'body',
      'content',
      'text',
      'caption',
      'message',
      'description',
      'detail',
      'note',
    );
    if (body) lines.push(body);
  }
  // 旧版卡片允许附带业务字段，例如订单号。
  const details = Object.entries(data).filter(
    ([key, value]) => !customFields.has(key) && (typeof value === 'string' || typeof value === 'number'),
  );
  return (
    <>
      {lines.length > 0 && (
        <ul className="dc-custom-lines">
          {keyedCardItems(lines).map(({ item, key }) => (
            <li key={key}>{item}</li>
          ))}
        </ul>
      )}
      {details.length > 0 && (
        <dl className="dc-custom-details">
          {details.map(([key, value]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>{String(value)}</dd>
            </div>
          ))}
        </dl>
      )}
    </>
  );
}

/** 多项统计保留 0、单位、注解与完整字段名。 */
export function StatDetails({ data }: { data: Record<string, unknown> }) {
  const metrics = cardItems(data, 'items', 'stats', 'metrics', 'data', 'rows', 'values');
  // 对比项共享字号，避免相邻值跨过长度阈值时出现不同的视觉权重。
  const entries = keyedCardItems(metrics.length ? metrics : [data]).map(({ item, key }) => ({
    item,
    key,
    value: cardText(item, 'value', 'score', ...detailFields, 'content'),
  }));
  const hasLongValue = entries.some(({ value }) => Array.from(value).length > 10);
  return (
    <dl className="dc-metrics" data-count={metrics.length || 1}>
      {entries.map(({ item, key, value }) => {
        const label = metrics.length ? cardText(asObject(item), ...labelFields) : '';
        const unit = cardText(asObject(item), 'unit', 'max');
        const note = cardText(asObject(item), 'note', 'caption', 'detail', 'description');
        if (!(label || value || unit || note)) return null;
        return (
          <div key={key} className="dc-metric">
            {label ? <dt>{label}</dt> : null}
            <dd>
              {value ? (
                <span className="dc-metric-value" data-long={hasLongValue || undefined}>
                  {value}
                </span>
              ) : null}
              {unit ? <span>{unit}</span> : null}
            </dd>
            {note && note !== value ? <dd>{note}</dd> : null}
          </div>
        );
      })}
    </dl>
  );
}

/** 列表与选项分别保留尾部值、提示和模型标记的选中状态；每条结果都能一键复制。 */
export function CardRows({
  data,
  choice = false,
  en,
}: {
  data: Record<string, unknown>;
  choice?: boolean;
  en: boolean;
}) {
  const [copied, setCopied] = useState<string>();
  const entries = choice
    ? cardItems(data, 'options', 'choices', 'items', 'rows')
    : cardItems(
        data,
        'rows',
        'items',
        'list',
        'entries',
        'data',
        'lines',
        'body',
        'content',
        'text',
        'options',
      );
  if (!entries.length) return null;
  async function copyRow(key: string, text: string) {
    if (!text) return;
    if (!(await writeClipboard(text))) return;
    setCopied(key);
    window.setTimeout(() => setCopied((current) => (current === key ? undefined : current)), 1600);
  }
  const parsedRows = keyedCardItems(entries).flatMap(({ item: entry, key }) => {
    const row = asObject(entry);
    const label =
      typeof entry === 'string' ? entry.trim() : cardText(entry, ...labelFields, 'content', 'value');
    const hint = cardText(row, ...(choice ? ['hint', ...detailFields, 'value'] : detailFields));
    const tail = choice
      ? ''
      : cardText(row, 'trailing', 'value', 'badge', 'tag', 'extra', 'right', 'status', 'price');
    const isMarked = (field: string) => row[field] === true || row[field] === 1 || row[field] === 'true';
    const selected = choice && ['selected', 'checked', 'active'].some(isMarked);
    const recommended = choice && !selected && isMarked('recommended');
    const href = safeUrl(row.url ?? row.href);
    if (!(label || hint || tail)) return [];
    return [{ key, label, hint, tail, selected, recommended, href }];
  });
  if (!parsedRows.length) return null;

  // 条目达 4 项且说明简短时，在宽浮空卡下自动排为双列以降低垂直高度、避免卡片内部滚动；仅含超长说明时保持单列。
  const hasLongDetail = parsedRows.some(
    (r) => Array.from(r.label).length > 36 || (r.hint !== r.label && Array.from(r.hint).length > 52),
  );
  const compactGrid = parsedRows.length >= 4 && !hasLongDetail;

  return (
    <ul
      className="dc-rows"
      data-choice={choice || undefined}
      data-compact-grid={compactGrid || undefined}
    >
      {parsedRows.map(({ key, label, hint, tail, selected, recommended, href }, index) => {
        const copiedNow = copied === key;
        const isPriceBadge = /^[¥$€£]|\d+\s*(?:元|起)/.test(tail);
        return (
          <li
            key={key}
            className="dc-row"
            data-long-tail={(tail !== label && Array.from(tail).length > 12) || undefined}
            data-selected={selected || undefined}
            data-recommended={recommended || undefined}
          >
            {choice ? (
              <span className="dc-choice-indicator" aria-hidden="true">
                {selected && <Check size={12} strokeWidth={2.5} />}
                {recommended && <Star size={12} />}
              </span>
            ) : (
              <span className="dc-row-index" aria-hidden="true">
                {index + 1}
              </span>
            )}
            <div className="dc-row-main">
              <div className="dc-row-title-line">
                {href ? (
                  <a className="dc-row-link" href={href} target="_blank" rel="noopener noreferrer">
                    {label || href}
                  </a>
                ) : (
                  <span className="dc-row-label">{label}</span>
                )}
              </div>
              {hint && hint !== label ? <p className="dc-row-hint">{hint}</p> : null}
            </div>
            <div className="dc-row-aside">
              {tail && tail !== label ? (
                <span className={isPriceBadge ? 'dc-price-badge' : 'dc-tail-badge'}>{tail}</span>
              ) : null}
              {selected || recommended ? (
                <span className="dc-selected-label">
                  {selected ? (en ? 'Selected' : '已选') : en ? 'Recommended' : '推荐'}
                </span>
              ) : null}
              {!choice ? (
                <button
                  type="button"
                  className="dc-row-copy"
                  data-copied={copiedNow || undefined}
                  aria-label={copiedNow ? (en ? 'Copied' : '已复制') : en ? 'Copy row' : '复制此项'}
                  title={copiedNow ? (en ? 'Copied' : '已复制') : en ? 'Copy row' : '复制此项'}
                  onClick={() => copyRow(key, [label, hint, tail].filter(Boolean).join(' '))}
                >
                  {copiedNow ? (
                    <Check size={13.5} aria-hidden="true" />
                  ) : (
                    <Copy size={13.5} aria-hidden="true" />
                  )}
                </button>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** 比赛数据成对展示队名和比分，单项评分沿用统计数字排版。 */
export function ScoreDetails({ data, en }: { en: boolean; data: Record<string, unknown> }) {
  const teams = (['home', 'away'] as const).map((side) => {
    const team = data[side] ?? data[side + '_team'] ?? data[side + 'Team'];
    return {
      side,
      name: cardText(team, 'name', 'team', 'title', 'label'),
      score:
        cardText(asObject(team), 'score', 'goals', 'points', 'value') ||
        cardText(data, side + '_score', side + 'Score'),
    };
  });
  if (!teams.some(({ name, score }) => name || score)) return <StatDetails data={data} />;
  const status = cardText(data, 'status', 'time', 'minute', 'period', 'state');
  return (
    <div className="dc-score">
      {status && <p className="dc-score-status">{status}</p>}
      <dl data-long={teams.some(({ score }) => Array.from(score).length > 3) || undefined}>
        {teams.map(({ side, name, score }) => (
          <div key={side}>
            <dt>
              <small>{side === 'home' ? (en ? 'Home' : '主队') : en ? 'Away' : '客队'}</small>
              {name}
            </dt>
            <dd>{score || '—'}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
