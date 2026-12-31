import { useLang, type Lang } from '../i18n';

/** 右上角的「中 / EN」切换：切换会开始一段新会话，进行中时由页面先确认。 */
export function LangSwitch({ onChange }: { onChange: (next: Lang) => void }) {
  const lang = useLang();
  return (
    <div className="lang-switch" role="group" aria-label="Language / 语言">
      {(
        [
          ['zh', '中'],
          ['en', 'EN'],
          ['it', 'IT'],
        ] as const
      ).map(([value, label]) => (
        <button
          key={value}
          type="button"
          className={lang === value ? 'on' : ''}
          aria-pressed={lang === value}
          title={value === 'zh' ? '中文' : value === 'en' ? 'English' : 'Italiano'}
          onClick={() => lang !== value && onChange(value)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
