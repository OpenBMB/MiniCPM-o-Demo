import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { IconButton } from './controls';
import { t } from '../i18n';

export function SegmentEditor({
  value,
  onChange,
  disabled,
  onError,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  onError: (error: unknown) => void;
}) {
  let segments: any[];
  try {
    segments = JSON.parse(value || '[]');
    if (
      !Array.isArray(segments) ||
      segments.some((s) => !s || typeof s !== 'object' || s.kind !== 'text')
    )
      throw new Error();
  } catch {
    return <p className="field-hint">{t('JSON 无效，请先在原始 JSON 中修正。')}</p>;
  }
  const write = (next: any[]) => onChange(JSON.stringify(next, null, 2));
  const update = (index: number, part: any) =>
    write(segments.map((s, i) => (i === index ? part : s)));
  return (
    <div className="content-editor">
      {segments.map((part, index) => (
        <div className="content-editor-item" key={index}>
          <div className="content-editor-heading">
            <span>
              {index + 1} · {part.kind}
            </span>
            <div>
              {[-1, 1].map((delta) => (
                <IconButton
                  key={delta}
                  label={delta < 0 ? t('上移') : t('下移')}
                  disabled={disabled || index + delta < 0 || index + delta >= segments.length}
                  onClick={() => {
                    const next = [...segments];
                    [next[index], next[index + delta]] = [next[index + delta], next[index]];
                    write(next);
                  }}
                >
                  {delta < 0 ? <ArrowUp size={13} /> : <ArrowDown size={13} />}
                </IconButton>
              ))}
              <IconButton
                label={t('删除片段')}
                disabled={disabled}
                onClick={() => write(segments.filter((_, i) => i !== index))}
              >
                <Trash2 size={13} />
              </IconButton>
            </div>
          </div>
          <textarea
            aria-label={t('System 文本 {n}', { n: index + 1 })}
            value={part.text || ''}
            rows={4}
            disabled={disabled}
            onChange={(e) => update(index, { kind: 'text', text: e.target.value })}
          />
        </div>
      ))}
      <div className="editor-add-row">
        <button
          className="secondary-button"
          disabled={disabled}
          onClick={() => write([...segments, { kind: 'text', text: '' }])}
        >
          <Plus size={12} />
          {t('文本')}
        </button>
      </div>
    </div>
  );
}
