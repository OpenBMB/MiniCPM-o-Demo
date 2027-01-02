import { t } from '../i18n';

export type SideView = 'chat' | 'units';

/** 对话区右上角的「对话 / Unit」切换：对话是整理过的内容，Unit 是模型每一秒的裸输出。 */
export function ViewSwitch({
  value,
  onChange,
}: {
  value: SideView;
  onChange: (next: SideView) => void;
}) {
  return (
    <div className="view-switch lang-switch" role="group" aria-label={t('对话区视图')}>
      {(
        [
          ['chat', t('对话'), t('整理后的对话内容')],
          ['units', 'Unit', t('每个 Unit 的输入与裸输出')],
        ] as const
      ).map(([key, label, title]) => (
        <button
          key={key}
          type="button"
          className={value === key ? 'on' : ''}
          title={title}
          aria-pressed={value === key}
          onClick={() => value !== key && onChange(key)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
