import { TIMED_TOOLS } from '../../uicard/web/tool-settings.js';
import { t } from '../shared/i18n';

/** 高级选项里的工具设置：每个工具最短多久返回结果。比这快就等到这个时间，比这慢就照常返回。 */
export function ToolSettings({
  value,
  onChange,
}: {
  value: Record<string, number>;
  onChange: (next: Record<string, number>) => void;
}) {
  return (
    <div className="tool-delays">
      {TIMED_TOOLS.map(({ tool, label: name }: { tool: string; label: () => string }) => {
        const label = name();
        return (
          <div className="tool-delay-row" key={tool}>
            <label htmlFor={`tool-min-${tool}`}>{label}</label>
            <input
              id={`tool-min-${tool}`}
              type="number"
              min={0}
              max={300000}
              step={100}
              value={value[tool] ?? 0}
              onChange={(e) =>
                onChange({ ...value, [tool]: Math.max(0, Number(e.target.value) || 0) })
              }
              aria-label={t('{tool}最短返回时间（毫秒）', { tool: label })}
            />
            <span>ms</span>
          </div>
        );
      })}
      <p className="field-hint">
        {t(
          '工具比这个时间快时，等到这个时间再把结果交给模型；0 表示不等。确认后下一次工具调用生效。',
        )}
      </p>
    </div>
  );
}
