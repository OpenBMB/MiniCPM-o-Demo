/**
 * Italian text cleanup for live transcripts and KittenTTS input.
 *
 * Keeps the fixes deliberately conservative: unambiguous accent corrections,
 * punctuation/word spacing, and English number words translated to Italian.
 * Ambiguous pairs such as "e"/"è" are left untouched.
 */

export interface ItalianNormalizeOptions {
  /** Whether a number phrase at the very end of the text is complete. */
  complete?: boolean;
}

const UNITS = ['zero', 'uno', 'due', 'tre', 'quattro', 'cinque', 'sei', 'sette', 'otto', 'nove'];
const TEENS = [
  'dieci',
  'undici',
  'dodici',
  'tredici',
  'quattordici',
  'quindici',
  'sedici',
  'diciassette',
  'diciotto',
  'diciannove',
];
const TENS: Record<number, string> = {
  20: 'venti',
  30: 'trenta',
  40: 'quaranta',
  50: 'cinquanta',
  60: 'sessanta',
  70: 'settanta',
  80: 'ottanta',
  90: 'novanta',
};
const ORDINAL_SPECIAL: Record<number, string> = {
  1: 'primo',
  2: 'secondo',
  3: 'terzo',
  4: 'quarto',
  5: 'quinto',
  6: 'sesto',
  7: 'settimo',
  8: 'ottavo',
  9: 'nono',
  10: 'decimo',
};

const EN_UNITS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
};
const EN_TEENS: Record<string, number> = {
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
};
const EN_TENS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};
const EN_SCALES: Record<string, number> = {
  hundred: 100,
  thousand: 1000,
  million: 1_000_000,
  billion: 1_000_000_000,
};
type EnOrdinalKind = 'unit' | 'teen' | 'tens' | 'hundred' | 'scale';
const EN_ORDINALS: Record<string, [number, EnOrdinalKind]> = {
  first: [1, 'unit'],
  second: [2, 'unit'],
  third: [3, 'unit'],
  fourth: [4, 'unit'],
  fifth: [5, 'unit'],
  sixth: [6, 'unit'],
  seventh: [7, 'unit'],
  eighth: [8, 'unit'],
  ninth: [9, 'unit'],
  tenth: [10, 'teen'],
  eleventh: [11, 'teen'],
  twelfth: [12, 'teen'],
  thirteenth: [13, 'teen'],
  fourteenth: [14, 'teen'],
  fifteenth: [15, 'teen'],
  sixteenth: [16, 'teen'],
  seventeenth: [17, 'teen'],
  eighteenth: [18, 'teen'],
  nineteenth: [19, 'teen'],
  twentieth: [20, 'tens'],
  thirtieth: [30, 'tens'],
  fortieth: [40, 'tens'],
  fiftieth: [50, 'tens'],
  sixtieth: [60, 'tens'],
  seventieth: [70, 'tens'],
  eightieth: [80, 'tens'],
  ninetieth: [90, 'tens'],
  hundredth: [100, 'hundred'],
  thousandth: [1000, 'scale'],
  millionth: [1_000_000, 'scale'],
  billionth: [1_000_000_000, 'scale'],
};

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const EN_WORDS = Array.from(
  new Set([
    ...Object.keys(EN_UNITS),
    ...Object.keys(EN_TEENS),
    ...Object.keys(EN_TENS),
    ...Object.keys(EN_SCALES),
    ...Object.keys(EN_ORDINALS),
  ]),
).sort((a, b) => b.length - a.length);
const EN_NUMBER_WORD = `(?:${EN_WORDS.map(escapeRegExp).join('|')})`;
const EN_NUMBER_RE = new RegExp(
  `(^|[^A-Za-z])(${EN_NUMBER_WORD}(?:(?:[ \\t]+(?:and[ \\t]+)?|[ \\t]*-[ \\t]*)${EN_NUMBER_WORD})*)(?![A-Za-z])`,
  'gi',
);
// Only unambiguous fixes: words with no common unaccented Italian form.
const ACCENT_FIXES: Record<string, string> = {
  perche: 'perché',
  perchè: 'perché',
  perch: 'perché',
  poiche: 'poiché',
  poichè: 'poiché',
  affinche: 'affinché',
  affinchè: 'affinché',
  finche: 'finché',
  finchè: 'finché',
  benche: 'benché',
  nonche: 'nonché',
  piu: 'più',
  citta: 'città',
  eta: 'età',
  cosi: 'così',
  gia: 'già',
  giu: 'giù',
  puo: 'può',
  cio: 'ciò',
  cioe: 'cioè',
  percio: 'perciò',
  pero: 'però',
  societa: 'società',
  universita: 'università',
  qualita: 'qualità',
  quantita: 'quantità',
  possibilita: 'possibilità',
  verita: 'verità',
  liberta: 'libertà',
  difficolta: 'difficoltà',
  attivita: 'attività',
  realta: 'realtà',
  velocita: 'velocità',
  caffe: 'caffè',
  lunedi: 'lunedì',
  martedi: 'martedì',
  mercoledi: 'mercoledì',
  giovedi: 'giovedì',
  venerdi: 'venerdì',
  sara: 'sarà',
  nè: 'né',
  sè: 'sé',
};
// Words that are also common names when capitalised: only fix the lowercase form.
const LOWERCASE_ONLY_FIXES = new Set(['sara']);
const WORD_PREFIX = '(^|[^\\p{L}\\p{N}_])';
const WORD_SUFFIX = '(?![\\p{L}\\p{N}_])';
const ACCENT_RE = new RegExp(
  `${WORD_PREFIX}(${Object.keys(ACCENT_FIXES)
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp)
    .join('|')})${WORD_SUFFIX}`,
  'giu',
);
const PROTECTED_RE = new RegExp(
  [
    '(?:https?://|www\\.)[^\\s<>"\']+',
    '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}',
    '(?:[A-Za-z0-9-]+\\.)+(?:com|org|net|it|io|gov|edu|cn|uk|de|fr|es|eu'
      + '|info|ai|app|dev|me|co|tv|ly|to|shop|store|cloud|site|online|xyz)\\b',
  ].join('|'),
  'gi',
);
const TRAILING_PUNCT_RE = /[.,;:!?)\]}'"]+$/;
const PLACEHOLDER_RE = /\uE000(\d+)\uE001/g;

function italianUnder100(number: number): string {
  if (number < 10) return UNITS[number];
  if (number < 20) return TEENS[number - 10];
  const tens = Math.floor(number / 10);
  const unit = number % 10;
  const tensWord = TENS[tens * 10];
  if (unit === 0) return tensWord;
  const suffix = UNITS[unit];
  if (unit === 1 || unit === 8) return tensWord.slice(0, -1) + suffix;
  return tensWord + suffix;
}

function italianUnder1000(number: number): string {
  const hundreds = Math.floor(number / 100);
  const rest = number % 100;
  if (hundreds === 0) return italianUnder100(rest);
  let prefix = hundreds === 1 ? 'cento' : UNITS[hundreds] + 'cento';
  if (rest === 0) return prefix;
  const restWord = italianUnder100(rest);
  if (restWord.startsWith('o')) prefix = prefix.slice(0, -1);
  return prefix + restWord;
}

export function italianCardinal(number: number): string {
  if (number < 0) return 'meno ' + italianCardinal(-number);
  if (number === 0) return 'zero';
  const parts: string[] = [];
  let remaining = number;
  for (const [scale, singular, plural] of [
    [1_000_000_000, 'miliardo', 'miliardi'],
    [1_000_000, 'milione', 'milioni'],
  ] as const) {
    const count = Math.floor(remaining / scale);
    remaining %= scale;
    if (count) {
      if (count === 1) parts.push('un ' + singular);
      else parts.push(italianCardinal(count) + ' ' + plural);
    }
  }
  if (remaining >= 1000) {
    const thousands = Math.floor(remaining / 1000);
    const rest = remaining % 1000;
    let chunk = thousands === 1 ? 'mille' : italianUnder1000(thousands) + 'mila';
    if (rest) chunk += italianUnder1000(rest);
    parts.push(chunk);
  } else if (remaining) {
    parts.push(italianUnder1000(remaining));
  }
  let result = parts.join(' ');
  const lastWord = result.split(' ').pop() ?? '';
  if (lastWord !== 'tre' && lastWord.endsWith('tre')) {
    result = result.slice(0, -3) + 'tré';
  }
  return result;
}

export function italianOrdinal(number: number): string {
  if (number <= 0) return 'zero';
  if (number === 1_000_000) return 'milionesimo';
  if (number === 1_000_000_000) return 'miliardesimo';
  if (ORDINAL_SPECIAL[number]) return ORDINAL_SPECIAL[number];
  const cardinal = italianCardinal(number);
  if (cardinal.endsWith('tré')) return cardinal.slice(0, -1) + 'eesimo';
  if (cardinal.endsWith('sei')) return cardinal + 'esimo';
  if (cardinal.endsWith('dieci')) return cardinal.slice(0, -5) + 'decimo';
  if (cardinal.endsWith('mila')) return cardinal.slice(0, -4) + 'millesimo';
  if (cardinal.endsWith('milioni')) {
    return cardinal.slice(0, -1).replaceAll(' ', '') + 'esimo';
  }
  return cardinal.slice(0, -1) + 'esimo';
}

function parseEnglishNumber(tokens: string[]): [number, boolean] | null {
  if (!tokens.length) return null;
  const words = tokens.map((token) => token.toLowerCase()).filter((token) => token !== 'and');
  if (!words.length) return null;
  let ordinalIndex = -1;
  for (let index = 0; index < words.length; index += 1) {
    if (EN_ORDINALS[words[index]]) {
      if (index !== words.length - 1) return null;
      ordinalIndex = index;
    }
  }
  let total = 0;
  let current = 0;
  let lastKind: string | null = null;
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index];
    let value: number;
    let kind: string;
    if (EN_ORDINALS[word]) {
      [value, kind] = EN_ORDINALS[word];
    } else if (word in EN_UNITS) {
      value = EN_UNITS[word];
      kind = 'unit';
    } else if (word in EN_TEENS) {
      value = EN_TEENS[word];
      kind = 'teen';
    } else if (word in EN_TENS) {
      value = EN_TENS[word];
      kind = 'tens';
    } else if (word === 'hundred') {
      value = 100;
      kind = 'hundred';
    } else if (word in EN_SCALES) {
      value = EN_SCALES[word];
      kind = 'scale';
    } else {
      return null;
    }
    if (kind === 'unit' || kind === 'teen') {
      if (lastKind === 'unit' || lastKind === 'teen' || lastKind === 'tens') {
        if (!(lastKind === 'tens' && kind === 'unit' && value >= 1 && value <= 9)) return null;
      }
      if (value === 0 && lastKind !== null) return null;
      current += value;
      lastKind = kind;
    } else if (kind === 'tens') {
      if (lastKind === 'unit' || lastKind === 'teen' || lastKind === 'tens') return null;
      current += value;
      lastKind = 'tens';
    } else if (kind === 'hundred') {
      if (lastKind === 'hundred' || current >= 100) return null;
      current = Math.max(current, 1) * 100;
      lastKind = 'hundred';
    } else {
      if (!current) {
        if (lastKind === 'scale') return null;
        current = 1;
      }
      total += current * value;
      current = 0;
      lastKind = 'scale';
    }
  }
  return [total + current, ordinalIndex >= 0];
}

function matchCase(source: string, result: string): string {
  if (source.length > 1 && source === source.toUpperCase()) return result.toUpperCase();
  if (/^[A-Z]/.test(source)) return result.charAt(0).toUpperCase() + result.slice(1);
  return result;
}

function singleItalianWord(word: string): string | null {
  const low = word.toLowerCase();
  if (low === 'and') return 'e';
  if (EN_ORDINALS[low]) return italianOrdinal(EN_ORDINALS[low][0]);
  if (low in EN_UNITS) return italianCardinal(EN_UNITS[low]);
  if (low in EN_TEENS) return italianCardinal(EN_TEENS[low]);
  if (low in EN_TENS) return italianCardinal(EN_TENS[low]);
  if (low in EN_SCALES) return italianCardinal(EN_SCALES[low]);
  return null;
}

function replaceEnglishNumbers(text: string, complete: boolean): string {
  let result = '';
  let last = 0;
  for (const match of text.matchAll(EN_NUMBER_RE)) {
    const prefix = match[1] ?? '';
    const raw = match[2];
    const offset = match.index ?? 0;
    result += text.slice(last, offset) + prefix;
    last = offset + match[0].length;
    if (!complete && last === text.length) {
      result += raw;
      continue;
    }
    const tokens = raw.split(/[ \t-]+/).filter(Boolean);
    const parsed = parseEnglishNumber(tokens);
    if (parsed) {
      const [value, isOrdinal] = parsed;
      const italian = isOrdinal ? italianOrdinal(value) : italianCardinal(value);
      result += matchCase(raw, italian);
      continue;
    }
    const parts: string[] = [];
    for (const token of raw.split(/([ \t-]+)/)) {
      if (!token) continue;
      if (/^[ \t-]+$/.test(token)) {
        parts.push(' ');
        continue;
      }
      const mapped = singleItalianWord(token);
      parts.push(mapped !== null ? matchCase(token, mapped) : token);
    }
    result += parts.join('').replace(/ +/g, ' ').trim();
  }
  return result + text.slice(last);
}

function fixAccents(text: string): string {
  const fixed = text.replace(ACCENT_RE, (_, prefix: string, source: string) => {
    if (LOWERCASE_ONLY_FIXES.has(source.toLowerCase()) && source !== source.toLowerCase())
      return prefix + source;
    const replacement = ACCENT_FIXES[source.toLowerCase()];
    return prefix + (replacement !== undefined ? matchCase(source, replacement) : source);
  });
  return fixed.replace(
    new RegExp(`${WORD_PREFIX}([cC])'e${WORD_SUFFIX}`, 'gu'),
    (_, prefix: string, c: string) => `${prefix}${c}'è`,
  );
}

function protectTokens(text: string): { masked: string; tokens: string[] } {
  const tokens: string[] = [];
  const masked = text.replace(PROTECTED_RE, (raw) => {
    const suffixMatch = TRAILING_PUNCT_RE.exec(raw);
    const suffix = suffixMatch?.[0] ?? '';
    const token = suffix ? raw.slice(0, raw.length - suffix.length) : raw;
    if (!token) return raw;
    const placeholder = `\uE000${tokens.length}\uE001`;
    tokens.push(token);
    return placeholder + suffix;
  });
  return { masked, tokens };
}

function restoreTokens(text: string, tokens: string[]): string {
  if (!tokens.length) return text;
  return text.replace(PLACEHOLDER_RE, (_, index: string) => tokens[Number(index)] ?? '');
}

function spaceText(text: string): string {
  text = text.replace(/\s+/g, ' ');
  text = text.replace(/ +([,.;:!?…)\]])/g, '$1');
  text = text.replace(/([(\[«]) +/g, '$1');
  text = text.replace(new RegExp(`([\\p{L}]) *['’] *(?=[\\p{L}])`, 'gu'), "$1'");
  text = text.replace(new RegExp(`([,;:])(?=\\p{L})`, 'gu'), '$1 ');
  text = text.replace(new RegExp(`([.!?…]+)(?=\\p{L})`, 'gu'), '$1 ');
  text = text.replace(new RegExp(`([)\\]])(?=\\p{L})`, 'gu'), '$1 ');
  text = text.replace(/ {2,}/g, ' ');
  return text;
}

/** NFC, whitespace and punctuation spacing without touching individual words. */
export function normalizeItalianSpacing(input: string): string {
  const text = input.normalize('NFC');
  const { masked, tokens } = protectTokens(text);
  return restoreTokens(spaceText(masked), tokens);
}

export function normalizeItalianText(
  input: string,
  options: ItalianNormalizeOptions = {},
): string {
  const text = input.normalize('NFC');
  const { masked, tokens } = protectTokens(text);
  let out = spaceText(masked);
  out = fixAccents(out);
  out = replaceEnglishNumbers(out, options.complete ?? true);
  out = spaceText(out);
  return restoreTokens(out, tokens);
}
