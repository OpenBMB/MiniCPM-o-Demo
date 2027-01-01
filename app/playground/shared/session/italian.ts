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

type ArithmeticTokenKind = 'word' | 'number' | 'symbol';
interface ArithmeticToken {
  raw: string;
  norm: string;
  start: number;
  end: number;
  kind: ArithmeticTokenKind;
}
interface ParsedNumber {
  value: number;
  endIndex: number;
  start: number;
  finish: number;
  isDigits: boolean;
}

const IT_ARITH_UNITS: Record<string, number> = {
  zero: 0,
  uno: 1,
  due: 2,
  tre: 3,
  quattro: 4,
  cinque: 5,
  sei: 6,
  sette: 7,
  otto: 8,
  nove: 9,
};
const IT_ARITH_TEENS: Record<string, number> = {
  dieci: 10,
  undici: 11,
  dodici: 12,
  tredici: 13,
  quattordici: 14,
  quindici: 15,
  sedici: 16,
  diciassette: 17,
  diciotto: 18,
  diciannove: 19,
};
const IT_ARITH_TENS: Array<[string, number]> = [
  ['venti', 20],
  ['trenta', 30],
  ['quaranta', 40],
  ['cinquanta', 50],
  ['sessanta', 60],
  ['settanta', 70],
  ['ottanta', 80],
  ['novanta', 90],
];
const IT_ARITH_HUNDREDS: Array<[string, number]> = [
  ['novecento', 900],
  ['ottocento', 800],
  ['settecento', 700],
  ['seicento', 600],
  ['cinquecento', 500],
  ['quattrocento', 400],
  ['trecento', 300],
  ['duecento', 200],
  ['cento', 100],
];
const IT_ARITH_SCALES: Record<string, number> = {
  milione: 1_000_000,
  milioni: 1_000_000,
  miliardo: 1_000_000_000,
  miliardi: 1_000_000_000,
};

function normalizeArithmeticWord(word: string): string {
  return word
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function italianUnder100FromWord(word: string): number | null {
  if (word in IT_ARITH_UNITS) return IT_ARITH_UNITS[word];
  if (word in IT_ARITH_TEENS) return IT_ARITH_TEENS[word];
  for (const [tensWord, tensValue] of IT_ARITH_TENS) {
    if (word === tensWord) return tensValue;
    if (word.startsWith(tensWord)) {
      const rest = word.slice(tensWord.length);
      if (rest in IT_ARITH_UNITS && IT_ARITH_UNITS[rest] > 0) return tensValue + IT_ARITH_UNITS[rest];
    }
    const stem = tensWord.slice(0, -1);
    if (word.startsWith(stem)) {
      const rest = word.slice(stem.length);
      if (rest === 'uno' || rest === 'otto') return tensValue + IT_ARITH_UNITS[rest];
    }
  }
  return null;
}

function italianUnder1000FromWord(word: string): number | null {
  const small = italianUnder100FromWord(word);
  if (small !== null) return small;
  for (const [prefix, value] of IT_ARITH_HUNDREDS) {
    if (word === prefix) return value;
    if (word.startsWith(prefix)) {
      const rest = word.slice(prefix.length);
      const parsed = italianUnder100FromWord(rest);
      if (parsed !== null) return value + parsed;
    }
    const stem = prefix.slice(0, -1);
    if (word.startsWith(stem)) {
      const rest = word.slice(stem.length);
      if (rest.startsWith('o')) {
        const parsed = italianUnder100FromWord(rest);
        if (parsed !== null) return value + parsed;
      }
    }
  }
  return null;
}

function italianWordValue(word: string): number | null {
  if (word === 'mille') return 1000;
  if (word.startsWith('mille')) {
    const rest = word.slice(5);
    if (!rest) return 1000;
    const parsed = italianUnder1000FromWord(rest);
    if (parsed !== null) return 1000 + parsed;
  }
  const milaIndex = word.indexOf('mila');
  if (milaIndex > 0) {
    const left = word.slice(0, milaIndex);
    const right = word.slice(milaIndex + 4);
    const leftValue = italianUnder1000FromWord(left);
    if (leftValue !== null) {
      if (!right) return leftValue * 1000;
      const rightValue = italianUnder1000FromWord(right);
      if (rightValue !== null) return leftValue * 1000 + rightValue;
    }
  }
  return italianUnder1000FromWord(word);
}

function tokenizeArithmetic(text: string): ArithmeticToken[] {
  const tokens: ArithmeticToken[] = [];
  const re = /[\p{L}]+|\d+(?:[.,]\d+)*|[+\-*×÷/=]/gu;
  for (const match of text.matchAll(re)) {
    const raw = match[0];
    const index = match.index ?? 0;
    let kind: ArithmeticTokenKind;
    if (/^\d/.test(raw)) kind = 'number';
    else if (/^[\p{L}]+$/u.test(raw)) kind = 'word';
    else kind = 'symbol';
    tokens.push({
      raw,
      norm: kind === 'word' ? normalizeArithmeticWord(raw) : raw,
      start: index,
      end: index + raw.length,
      kind,
    });
  }
  return tokens;
}

function onlyArithmeticSpace(text: string, end: number, start: number): boolean {
  return /^\s*$/.test(text.slice(end, start));
}

function parseArithmeticNumberToken(raw: string): number | null {
  if (/^\d{1,3}(?:\.\d{3})+$/.test(raw)) return Number(raw.replaceAll('.', ''));
  if (/^\d+(?:,\d+)?$/.test(raw)) return Number(raw.replace(',', '.'));
  if (/^\d+(?:\.\d+)?$/.test(raw)) return Number(raw);
  return null;
}

function parseArithmeticNumber(
  tokens: ArithmeticToken[],
  index: number,
  text: string,
): ParsedNumber | null {
  const token = tokens[index];
  if (!token) return null;
  if (token.kind === 'number') {
    const value = parseArithmeticNumberToken(token.raw);
    if (value === null || !Number.isFinite(value)) return null;
    const next = tokens[index + 1];
    if (next && next.start === token.end && next.kind === 'word') return null;
    return {
      value,
      endIndex: index + 1,
      start: token.start,
      finish: token.end,
      isDigits: true,
    };
  }
  if (token.kind !== 'word') return null;
  let total = 0;
  let current = 0;
  let pos = index;
  let consumed = false;
  let finish = token.end;
  while (pos < tokens.length) {
    const item = tokens[pos];
    if (item.kind !== 'word') break;
    if (pos > index) {
      const previous = tokens[pos - 1];
      if (!onlyArithmeticSpace(text, previous.end, item.start)) break;
    }
    const word = item.norm;
    if (word in IT_ARITH_SCALES) {
      const scale = IT_ARITH_SCALES[word];
      const count = current || 1;
      total += count * scale;
      current = 0;
      consumed = true;
      finish = item.end;
      pos += 1;
      continue;
    }
    let value: number | null = null;
    if (word === 'un') {
      const next = tokens[pos + 1];
      if (
        next &&
        next.kind === 'word' &&
        onlyArithmeticSpace(text, item.end, next.start) &&
        next.norm in IT_ARITH_SCALES
      )
        value = 1;
    } else {
      value = italianWordValue(word);
    }
    if (value === null) break;
    current += value;
    consumed = true;
    finish = item.end;
    pos += 1;
  }
  if (!consumed) return null;
  return {
    value: total + current,
    endIndex: pos,
    start: token.start,
    finish,
    isDigits: false,
  };
}

function parseArithmeticOperator(
  tokens: ArithmeticToken[],
  index: number,
  text: string,
): { op: '+' | '-' | '*' | '/'; endIndex: number; finish: number } | null {
  const token = tokens[index];
  if (!token) return null;
  if (token.kind === 'symbol') {
    let op: '+' | '-' | '*' | '/';
    if (token.raw === '+') op = '+';
    else if (token.raw === '-') op = '-';
    else if (token.raw === '*' || token.raw === '×') op = '*';
    else if (token.raw === '/' || token.raw === '÷') op = '/';
    else return null;
    return { op, endIndex: index + 1, finish: token.end };
  }
  if (token.kind !== 'word') return null;
  const word = token.norm;
  if (word === 'piu') return { op: '+', endIndex: index + 1, finish: token.end };
  if (word === 'meno') return { op: '-', endIndex: index + 1, finish: token.end };
  if (word === 'per' || word === 'volte') return { op: '*', endIndex: index + 1, finish: token.end };
  if (word === 'diviso' || word === 'fratto') {
    const next = tokens[index + 1];
    if (
      word === 'diviso' &&
      next &&
      next.kind === 'word' &&
      next.norm === 'per' &&
      onlyArithmeticSpace(text, token.end, next.start)
    )
      return { op: '/', endIndex: index + 2, finish: next.end };
    return { op: '/', endIndex: index + 1, finish: token.end };
  }
  if (word === 'moltiplicato' || word === 'moltiplicata') {
    const next = tokens[index + 1];
    if (
      next &&
      next.kind === 'word' &&
      next.norm === 'per' &&
      onlyArithmeticSpace(text, token.end, next.start)
    )
      return { op: '*', endIndex: index + 2, finish: next.end };
    return { op: '*', endIndex: index + 1, finish: token.end };
  }
  if (token.raw === 'x' || token.raw === 'X') return { op: '*', endIndex: index + 1, finish: token.end };
  return null;
}

function parseArithmeticConnector(
  tokens: ArithmeticToken[],
  index: number,
  text: string,
): { endIndex: number; finish: number } | null {
  const token = tokens[index];
  if (!token) return null;
  if (token.kind === 'symbol' && token.raw === '=') {
    return { endIndex: index + 1, finish: token.end };
  }
  if (token.kind !== 'word') return null;
  const rawLower = token.raw.toLowerCase();
  const word = token.norm;
  let endIndex = index + 1;
  let finish = token.end;
  const consumeWord = (expected: string): boolean => {
    const next = tokens[endIndex];
    if (
      next &&
      next.kind === 'word' &&
      next.norm === expected &&
      onlyArithmeticSpace(text, finish, next.start)
    ) {
      endIndex += 1;
      finish = next.end;
      return true;
    }
    return false;
  };
  if (word === 'uguale' || word === 'uguali' || word === 'equivale' || word === 'equivalgono') {
    consumeWord('a');
    return { endIndex, finish };
  }
  if (word === 'e' || word === 'da') {
    if (rawLower === 'è' || rawLower === 'dà') return { endIndex, finish };
    if (word === 'e' && (tokens[endIndex]?.norm === 'uguale' || tokens[endIndex]?.norm === 'uguali')) {
      const next = tokens[endIndex];
      if (next && onlyArithmeticSpace(text, finish, next.start)) {
        endIndex += 1;
        finish = next.end;
        consumeWord('a');
        return { endIndex, finish };
      }
    }
    return null;
  }
  if (['fa', 'fanno', 'sono', 'risulta', 'risultano', 'vale'].includes(word)) {
    return { endIndex, finish };
  }
  return null;
}

function formatArithmeticDigits(value: number): string {
  if (Number.isInteger(value)) return String(value);
  const rounded = Math.round(value * 1e9) / 1e9;
  return String(rounded).replace('.', ',');
}

function fixItalianArithmetic(text: string, complete: boolean): string {
  const tokens = tokenizeArithmetic(text);
  if (!tokens.length) return text;
  const replacements: Array<{ start: number; end: number; text: string }> = [];
  let index = 0;
  while (index < tokens.length) {
    const left = parseArithmeticNumber(tokens, index, text);
    if (!left) {
      index += 1;
      continue;
    }
    let cursor = left.endIndex;
    if (cursor >= tokens.length || !onlyArithmeticSpace(text, left.finish, tokens[cursor].start)) {
      index = left.endIndex;
      continue;
    }
    const operator = parseArithmeticOperator(tokens, cursor, text);
    if (
      !operator ||
      operator.endIndex >= tokens.length ||
      !onlyArithmeticSpace(text, operator.finish, tokens[operator.endIndex].start)
    ) {
      index = left.endIndex;
      continue;
    }
    const right = parseArithmeticNumber(tokens, operator.endIndex, text);
    if (!right) {
      index = left.endIndex;
      continue;
    }
    cursor = right.endIndex;
    if (cursor >= tokens.length || !onlyArithmeticSpace(text, right.finish, tokens[cursor].start)) {
      index = left.endIndex;
      continue;
    }
    const connector = parseArithmeticConnector(tokens, cursor, text);
    if (
      !connector ||
      connector.endIndex >= tokens.length ||
      !onlyArithmeticSpace(text, connector.finish, tokens[connector.endIndex].start)
    ) {
      index = left.endIndex;
      continue;
    }
    const result = parseArithmeticNumber(tokens, connector.endIndex, text);
    if (!result) {
      index = left.endIndex;
      continue;
    }
    if (!complete && result.finish === text.length) {
      // The result word or number may still be streaming; wait for the tail.
      index = result.endIndex;
      continue;
    }
    let expected: number;
    if (operator.op === '+') expected = left.value + right.value;
    else if (operator.op === '-') expected = left.value - right.value;
    else if (operator.op === '*') expected = left.value * right.value;
    else if (right.value === 0) {
      index = result.endIndex;
      continue;
    } else expected = left.value / right.value;
    if (!Number.isFinite(expected)) {
      index = result.endIndex;
      continue;
    }
    const delta = Math.abs(result.value - expected);
    const tolerance = Math.max(1e-9, Math.abs(expected) * 1e-9);
    if (delta <= tolerance) {
      index = result.endIndex;
      continue;
    }
    let replacement: string | null = null;
    if (result.isDigits) {
      replacement = formatArithmeticDigits(expected);
    } else if (Number.isInteger(expected) && Math.abs(expected) <= 1_000_000_000) {
      replacement = italianCardinal(expected);
    }
    if (replacement === null) {
      index = result.endIndex;
      continue;
    }
    const source = text.slice(result.start, result.finish);
    replacements.push({
      start: result.start,
      end: result.finish,
      text: matchCase(source, replacement),
    });
    index = result.endIndex;
  }
  if (!replacements.length) return text;
  let out = '';
  let last = 0;
  for (const replacement of replacements) {
    out += text.slice(last, replacement.start) + replacement.text;
    last = replacement.end;
  }
  return out + text.slice(last);
}

type MixedComponentKind =
  | 'unit'
  | 'teen'
  | 'tens'
  | 'hundred'
  | 'scale'
  | 'compound'
  | 'it_hundred'
  | 'it_scale';

interface MixedComponent {
  raw: string;
  value: number;
  kind: MixedComponentKind;
  english: boolean;
  ordinal: boolean;
  start: number;
  end: number;
}

interface WordEntry {
  start: number;
  end: number;
  components: MixedComponent[] | null;
  kind: 'english' | 'italian' | 'mixed' | null;
}

const MIXED_WORD_RE = /\p{L}+/gu;
const MIXED_GAP_RE = /^(?:[ \t]+|[ \t]*-[ \t]*)$/;

function englishNumberComponent(
  word: string,
): { value: number; kind: MixedComponentKind; ordinal: boolean } | null {
  const low = word.toLowerCase();
  if (low in EN_UNITS) return { value: EN_UNITS[low], kind: 'unit', ordinal: false };
  if (low in EN_TEENS) return { value: EN_TEENS[low], kind: 'teen', ordinal: false };
  if (low in EN_TENS) return { value: EN_TENS[low], kind: 'tens', ordinal: false };
  if (low === 'hundred') return { value: 100, kind: 'hundred', ordinal: false };
  if (low === 'thousand' || low === 'million' || low === 'billion')
    return { value: EN_SCALES[low], kind: 'scale', ordinal: false };
  if (low in EN_ORDINALS) {
    const [value, kind] = EN_ORDINALS[low];
    return { value, kind, ordinal: true };
  }
  return null;
}

function italianNumberComponent(
  word: string,
): { value: number; kind: MixedComponentKind } | null {
  const value = italianWordValue(normalizeArithmeticWord(word));
  if (value === null || !Number.isInteger(value) || value < 0 || value > 1_000_000_000)
    return null;
  if (value < 10) return { value, kind: 'unit' };
  if (value < 20) return { value, kind: 'teen' };
  if (value < 100) return { value, kind: value % 10 === 0 ? 'tens' : 'compound' };
  if (value < 1000) return { value, kind: 'it_hundred' };
  return { value, kind: 'it_scale' };
}

function segmentTokenComponents(
  token: string,
): { components: MixedComponent[]; kind: 'english' | 'italian' | 'mixed' } | null {
  const english = englishNumberComponent(token);
  if (english) {
    return {
      components: [
        {
          raw: token,
          value: english.value,
          kind: english.kind,
          english: true,
          ordinal: english.ordinal,
          start: 0,
          end: token.length,
        },
      ],
      kind: 'english',
    };
  }
  const italian = italianNumberComponent(token);
  if (italian) {
    return {
      components: [
        {
          raw: token,
          value: italian.value,
          kind: italian.kind,
          english: false,
          ordinal: false,
          start: 0,
          end: token.length,
        },
      ],
      kind: 'italian',
    };
  }

  const memo = new Map<number, MixedComponent[] | null>();
  const solve = (pos: number): MixedComponent[] | null => {
    if (pos === token.length) return [];
    if (memo.has(pos)) return memo.get(pos) ?? null;
    for (let end = token.length; end > pos; end -= 1) {
      const piece = token.slice(pos, end);
      const parsed = englishNumberComponent(piece);
      if (!parsed) continue;
      const rest = solve(end);
      if (!rest) continue;
      const result: MixedComponent[] = [
        {
          raw: piece,
          value: parsed.value,
          kind: parsed.kind,
          english: true,
          ordinal: parsed.ordinal,
          start: pos,
          end,
        },
        ...rest,
      ];
      memo.set(pos, result);
      return result;
    }
    for (let end = token.length; end > pos; end -= 1) {
      const piece = token.slice(pos, end);
      const parsed = italianNumberComponent(piece);
      if (!parsed) continue;
      const rest = solve(end);
      if (!rest) continue;
      const result: MixedComponent[] = [
        {
          raw: piece,
          value: parsed.value,
          kind: parsed.kind,
          english: false,
          ordinal: false,
          start: pos,
          end,
        },
        ...rest,
      ];
      memo.set(pos, result);
      return result;
    }
    memo.set(pos, null);
    return null;
  };

  const components = solve(0);
  if (!components || !components.some((component) => component.english)) return null;
  return { components, kind: 'mixed' };
}

function parseMixedNumberComponents(
  components: MixedComponent[],
): [number, boolean] | null {
  if (!components.length) return null;
  let total = 0;
  let current = 0;
  let lastKind: string | null = null;
  let hasOrdinal = false;
  for (let index = 0; index < components.length; index += 1) {
    const component = components[index];
    if (component.ordinal) {
      if (index !== components.length - 1) return null;
      hasOrdinal = true;
    }
    const value = component.value;
    const kind = component.kind;
    if (kind === 'unit' || kind === 'teen') {
      if (lastKind === 'unit' || lastKind === 'teen' || lastKind === 'tens' || lastKind === 'compound') {
        if (!(lastKind === 'tens' && kind === 'unit' && value >= 1 && value <= 9)) return null;
      }
      if (value === 0 && lastKind !== null) return null;
      current += value;
      lastKind = kind;
    } else if (kind === 'tens') {
      if (lastKind === 'unit' || lastKind === 'teen' || lastKind === 'tens' || lastKind === 'compound')
        return null;
      current += value;
      lastKind = 'tens';
    } else if (kind === 'compound') {
      if (
        lastKind !== null &&
        lastKind !== 'hundred' &&
        lastKind !== 'it_hundred' &&
        lastKind !== 'scale' &&
        lastKind !== 'it_scale'
      )
        return null;
      current += value;
      lastKind = 'compound';
    } else if (kind === 'hundred') {
      if (lastKind === 'hundred' || lastKind === 'it_hundred' || lastKind === 'compound' || current >= 100)
        return null;
      current = Math.max(current, 1) * 100;
      lastKind = 'hundred';
    } else if (kind === 'scale') {
      if (!current) {
        if (lastKind === 'scale' || lastKind === 'it_scale') return null;
        current = 1;
      }
      total += current * value;
      current = 0;
      lastKind = 'scale';
    } else if (kind === 'it_hundred') {
      if (
        lastKind === 'unit' ||
        lastKind === 'teen' ||
        lastKind === 'tens' ||
        lastKind === 'compound' ||
        lastKind === 'hundred' ||
        lastKind === 'it_hundred'
      )
        return null;
      current += value;
      lastKind = 'it_hundred';
    } else if (kind === 'it_scale') {
      if (lastKind !== null) return null;
      total += value;
      current = 0;
      lastKind = 'it_scale';
    } else {
      return null;
    }
  }
  const result = total + current;
  if (result < 0) return null;
  return [result, hasOrdinal];
}

function replaceMixedNumbers(text: string, complete: boolean): string {
  const entries: WordEntry[] = [];
  for (const match of text.matchAll(MIXED_WORD_RE)) {
    const start = match.index ?? 0;
    const raw = match[0];
    const segmented = segmentTokenComponents(raw);
    entries.push({
      start,
      end: start + raw.length,
      components: segmented ? segmented.components : null,
      kind: segmented ? segmented.kind : null,
    });
  }

  const replacements: Array<{ start: number; end: number; text: string }> = [];
  let index = 0;
  while (index < entries.length) {
    const entry = entries[index];
    if (!entry.components || !entry.kind) {
      index += 1;
      continue;
    }
    const run: Array<{
      start: number;
      end: number;
      components: MixedComponent[];
      kind: 'english' | 'italian' | 'mixed';
    }> = [{ start: entry.start, end: entry.end, components: entry.components, kind: entry.kind }];
    index += 1;
    while (index < entries.length) {
      const next = entries[index];
      const gap = text.slice(run[run.length - 1].end, next.start);
      if (!next.components || !next.kind || !MIXED_GAP_RE.test(gap)) break;
      run.push({
        start: next.start,
        end: next.end,
        components: next.components,
        kind: next.kind,
      });
      index += 1;
    }

    const runStart = run[0].start;
    const runEnd = run[run.length - 1].end;
    const allEnglish = run.every((item) => item.kind === 'english');
    const allItalian = run.every((item) => item.kind === 'italian');
    if (allEnglish || (allItalian && run.length === 1)) continue;
    if (!complete && runEnd === text.length) continue;

    const flat: Array<{ component: MixedComponent; tokenStart: number }> = [];
    for (const item of run) {
      for (const component of item.components) {
        flat.push({ component, tokenStart: item.start });
      }
    }
    const parsed = parseMixedNumberComponents(flat.map((item) => item.component));
    const source = text.slice(runStart, runEnd);
    if (parsed) {
      const [value, ordinal] = parsed;
      if (value > 1_000_000_000) continue;
      let replacement = ordinal ? italianOrdinal(value) : italianCardinal(value);
      replacement = matchCase(source, replacement);
      if (replacement !== source) replacements.push({ start: runStart, end: runEnd, text: replacement });
      continue;
    }

    const pieces: string[] = [];
    for (const item of flat) {
      const { component, tokenStart } = item;
      const raw = text.slice(tokenStart + component.start, tokenStart + component.end);
      if (component.english) {
        const mapped = component.ordinal ? italianOrdinal(component.value) : singleItalianWord(raw);
        pieces.push(matchCase(raw, mapped ?? raw));
      } else {
        pieces.push(raw);
      }
    }
    const replacement = pieces.filter(Boolean).join(' ');
    if (replacement !== source) replacements.push({ start: runStart, end: runEnd, text: replacement });
  }

  if (!replacements.length) return text;
  let out = '';
  let last = 0;
  for (const replacement of replacements) {
    out += text.slice(last, replacement.start) + replacement.text;
    last = replacement.end;
  }
  return out + text.slice(last);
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

/**
 * Join a streamed fragment to the previous text.
 *
 * The model occasionally starts a new unit without the leading word space.
 * Insert one between word characters, but never between two digits so split
 * numbers stay intact.
 */
export function joinItalianChunks(previous: string, next: string): string {
  if (!previous) return next;
  if (!next) return previous;
  const last = previous.charAt(previous.length - 1);
  const first = next.charAt(0);
  const wordChar = /[\p{L}\p{N}]/u;
  if (!wordChar.test(last) || !wordChar.test(first)) return previous + next;
  if (/\d/.test(last) && /\d/.test(first)) return previous + next;
  return `${previous} ${next}`;
}

const ITALIAN_SPEECH_MIN_CHARS = 16;
const ITALIAN_SPEECH_TARGET_CHARS = 44;
const ITALIAN_SPEECH_PUNCTUATION_MAX_CHARS = 88;
const ITALIAN_SPEECH_HARD_MAX_CHARS = 220;
const ITALIAN_SPEECH_BREAK_RE = /(?:[.!?…]+|[,;:]+)[)\]”"']?(?=\s|$)/g;

function wordBreakCut(text: string, target: number): number {
  const before = text.lastIndexOf(' ', Math.min(target, text.length - 1));
  if (before >= ITALIAN_SPEECH_MIN_CHARS) return before;
  const after = text.indexOf(' ', target);
  return after > 0 ? after : 0;
}

/**
 * Split streamed Italian text into early, speakable TTS pieces.
 *
 * Prefers punctuation boundaries at or after a small minimum so a short
 * greeting is merged with the next phrase instead of leaving a pause after it.
 * Long unpunctuated text is cut at a word boundary near the target length;
 * short trailing fragments stay buffered until the next model delta or the
 * end-of-turn flush.
 */
export function takeItalianSpeechChunks(input: string): { chunks: string[]; rest: string } {
  let buffer = input.trim();
  const chunks: string[] = [];
  while (buffer) {
    ITALIAN_SPEECH_BREAK_RE.lastIndex = 0;
    let punctuationCut = 0;
    let match: RegExpExecArray | null;
    while ((match = ITALIAN_SPEECH_BREAK_RE.exec(buffer))) {
      const end = match.index + match[0].length;
      if (end >= ITALIAN_SPEECH_MIN_CHARS) {
        punctuationCut = end;
        break;
      }
    }
    let cut = 0;
    if (punctuationCut > 0 && punctuationCut <= ITALIAN_SPEECH_PUNCTUATION_MAX_CHARS) {
      cut = punctuationCut;
    } else if (buffer.length >= ITALIAN_SPEECH_TARGET_CHARS) {
      cut = wordBreakCut(buffer, ITALIAN_SPEECH_TARGET_CHARS);
    }
    if (!cut && buffer.length >= ITALIAN_SPEECH_HARD_MAX_CHARS) {
      cut = buffer.lastIndexOf(' ', ITALIAN_SPEECH_HARD_MAX_CHARS);
      if (!cut) cut = ITALIAN_SPEECH_HARD_MAX_CHARS;
    }
    if (!cut) break;
    const piece = buffer.slice(0, cut).trim();
    buffer = buffer.slice(cut).trimStart();
    if (piece) chunks.push(piece);
  }
  return { chunks, rest: buffer.trim() };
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
  out = replaceMixedNumbers(out, options.complete ?? true);
  out = replaceEnglishNumbers(out, options.complete ?? true);
  out = fixItalianArithmetic(out, options.complete ?? true);
  out = spaceText(out);
  return restoreTokens(out, tokens);
}
