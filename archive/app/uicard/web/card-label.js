/**
 * Compact mobile tab text; the full label remains available as its title.
 * 宽度按「中文字 = 2、字母数字 = 1」计，最多 10（约 5 个汉字或 10 个英文字母），中英文标签显示的长度差不多。
 */
const MAX_WIDTH = 10;

export function mobileCardLabel(label) {
  const characters = Array.from(String(label ?? ''));
  const width = (ch) => (/[ -~]/.test(ch) ? 1 : 2);
  let used = 0;
  for (let i = 0; i < characters.length; i += 1) {
    used += width(characters[i]);
    if (used > MAX_WIDTH) return `${characters.slice(0, i).join('').trimEnd()}…`;
  }
  return characters.join('');
}
