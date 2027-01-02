import { useId, useState } from 'react';
import { qualities } from './preferences';

export function Clarity({
  en,
  width,
  disabled,
  change,
}: {
  en: boolean;
  width: number;
  disabled: boolean;
  change: (value: number) => void;
}) {
  const [tip, show] = useState(false);
  const id = useId();
  return (
    <div
      className="clarity"
      role="radiogroup"
      aria-label={en ? 'Clarity' : '清晰度'}
      aria-disabled={disabled}
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') show(true);
      }}
      onPointerLeave={() => show(false)}
      onBlur={() => show(false)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') show(false);
      }}
    >
      {qualities.map((q) => (
        <label key={q.width}>
          <input
            type="radio"
            name={id}
            checked={width === q.width}
            disabled={disabled}
            aria-describedby={tip ? id : undefined}
            onFocus={() => show(true)}
            onClick={() => show(false)}
            onChange={() => change(q.width)}
          />
          <span>{en ? q.en : q.zh}</span>
        </label>
      ))}
      {tip && !disabled && (
        <span role="tooltip" id={id}>
          {en
            ? 'Standard uses 640 × 480 with 2 slices. HD uses 1280 × 720 with 4 slices. HD shows more detail but needs more bandwidth and inference capacity. Slower connections or devices may lag.'
            : '普通为 640 × 480，2 片切片。高清为 1280 × 720，4 片切片。高清能看清更多细节，但会增加带宽和推理开销，网络或设备性能不足时可能影响流畅性。'}
        </span>
      )}
    </div>
  );
}
