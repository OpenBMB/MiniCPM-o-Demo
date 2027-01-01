"""Italian text cleanup shared by the TTS endpoint.

The model can occasionally lose accents, emit English number words, or glue
punctuation to words.  Normalisation is deliberately conservative: it fixes
unambiguous spellings and formats the text, without rewriting Italian words
that are valid both with and without an accent (for example ``e``/``è``).
"""

from __future__ import annotations

import re
import unicodedata
from typing import NamedTuple

_LETTER = r"[^\W\d_]"

_UNITS = ("zero", "uno", "due", "tre", "quattro", "cinque", "sei", "sette", "otto", "nove")
_TEENS = (
    "dieci",
    "undici",
    "dodici",
    "tredici",
    "quattordici",
    "quindici",
    "sedici",
    "diciassette",
    "diciotto",
    "diciannove",
)
_TENS = {
    20: "venti",
    30: "trenta",
    40: "quaranta",
    50: "cinquanta",
    60: "sessanta",
    70: "settanta",
    80: "ottanta",
    90: "novanta",
}
_ORDINAL_SPECIAL = {
    1: "primo",
    2: "secondo",
    3: "terzo",
    4: "quarto",
    5: "quinto",
    6: "sesto",
    7: "settimo",
    8: "ottavo",
    9: "nono",
    10: "decimo",
}

_EN_UNITS = {
    "zero": 0,
    "one": 1,
    "two": 2,
    "three": 3,
    "four": 4,
    "five": 5,
    "six": 6,
    "seven": 7,
    "eight": 8,
    "nine": 9,
}
_EN_TEENS = {
    "ten": 10,
    "eleven": 11,
    "twelve": 12,
    "thirteen": 13,
    "fourteen": 14,
    "fifteen": 15,
    "sixteen": 16,
    "seventeen": 17,
    "eighteen": 18,
    "nineteen": 19,
}
_EN_TENS = {
    "twenty": 20,
    "thirty": 30,
    "forty": 40,
    "fifty": 50,
    "sixty": 60,
    "seventy": 70,
    "eighty": 80,
    "ninety": 90,
}
_EN_SCALES = {"hundred": 100, "thousand": 1000, "million": 1_000_000, "billion": 1_000_000_000}
_EN_ORDINALS = {
    "first": (1, "unit"),
    "second": (2, "unit"),
    "third": (3, "unit"),
    "fourth": (4, "unit"),
    "fifth": (5, "unit"),
    "sixth": (6, "unit"),
    "seventh": (7, "unit"),
    "eighth": (8, "unit"),
    "ninth": (9, "unit"),
    "tenth": (10, "teen"),
    "eleventh": (11, "teen"),
    "twelfth": (12, "teen"),
    "thirteenth": (13, "teen"),
    "fourteenth": (14, "teen"),
    "fifteenth": (15, "teen"),
    "sixteenth": (16, "teen"),
    "seventeenth": (17, "teen"),
    "eighteenth": (18, "teen"),
    "nineteenth": (19, "teen"),
    "twentieth": (20, "tens"),
    "thirtieth": (30, "tens"),
    "fortieth": (40, "tens"),
    "fiftieth": (50, "tens"),
    "sixtieth": (60, "tens"),
    "seventieth": (70, "tens"),
    "eightieth": (80, "tens"),
    "ninetieth": (90, "tens"),
    "hundredth": (100, "hundred"),
    "thousandth": (1000, "scale"),
    "millionth": (1_000_000, "scale"),
    "billionth": (1_000_000_000, "scale"),
}

_EN_WORDS = sorted(
    {
        *(list(_EN_UNITS) + list(_EN_TEENS) + list(_EN_TENS) + list(_EN_SCALES) + list(_EN_ORDINALS)),
    },
    key=len,
    reverse=True,
)
_EN_NUMBER_WORD = "(?:" + "|".join(re.escape(word) for word in _EN_WORDS) + ")"
_EN_NUMBER_RE = re.compile(
    r"(?<![A-Za-z])"
    + _EN_NUMBER_WORD
    + r"(?:(?:[ \t]+(?:and[ \t]+)?|[ \t]*-[ \t]*)"
    + _EN_NUMBER_WORD
    + r")*(?![A-Za-z])",
    re.IGNORECASE,
)
_EN_WORD_RE = re.compile(_EN_NUMBER_WORD, re.IGNORECASE)

# Only unambiguous fixes: words that have no common unaccented Italian form.
_ACCENT_FIXES = {
    "perche": "perché",
    "perchè": "perché",
    "perch": "perché",
    "poiche": "poiché",
    "poichè": "poiché",
    "affinche": "affinché",
    "affinchè": "affinché",
    "finche": "finché",
    "finchè": "finché",
    "benche": "benché",
    "nonche": "nonché",
    "piu": "più",
    "citta": "città",
    "eta": "età",
    "cosi": "così",
    "gia": "già",
    "giu": "giù",
    "puo": "può",
    "cio": "ciò",
    "cioe": "cioè",
    "percio": "perciò",
    "pero": "però",
    "societa": "società",
    "universita": "università",
    "qualita": "qualità",
    "quantita": "quantità",
    "possibilita": "possibilità",
    "verita": "verità",
    "liberta": "libertà",
    "difficolta": "difficoltà",
    "attivita": "attività",
    "realta": "realtà",
    "velocita": "velocità",
    "caffe": "caffè",
    "lunedi": "lunedì",
    "martedi": "martedì",
    "mercoledi": "mercoledì",
    "giovedi": "giovedì",
    "venerdi": "venerdì",
    "sara": "sarà",
    "nè": "né",
    "sè": "sé",
}
# Words that are also common names when capitalised: only fix the lowercase form.
_LOWERCASE_ONLY_FIXES = {"sara"}
_ACCENT_RE = re.compile(
    r"(?<![\w])(?:"
    + "|".join(re.escape(word) for word in sorted(_ACCENT_FIXES, key=len, reverse=True))
    + r")(?![\w])",
    re.IGNORECASE,
)

_PROTECTED_RE = re.compile(
    "|".join(
        (
            r"(?:https?://|www\.)[^\s<>\"']+",
            r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}",
            r"(?:[A-Za-z0-9-]+\.)+(?:com|org|net|it|io|gov|edu|cn|uk|de|fr|es|eu"
            r"|info|ai|app|dev|me|co|tv|ly|to|shop|store|cloud|site|online|xyz)\b",
        )
    ),
    re.IGNORECASE,
)
_TRAILING_PUNCT_RE = re.compile(r"[.,;:!?)\]}'\"]+$")
_PLACEHOLDER_RE = re.compile("\ue000(\\d+)\ue001")


def _italian_under_100(number: int) -> str:
    if number < 10:
        return _UNITS[number]
    if number < 20:
        return _TEENS[number - 10]
    tens, unit = divmod(number, 10)
    tens_word = _TENS[tens * 10]
    if unit == 0:
        return tens_word
    suffix = _UNITS[unit]
    if unit in (1, 8):
        return tens_word[:-1] + suffix
    return tens_word + suffix


def _italian_under_1000(number: int) -> str:
    hundreds, rest = divmod(number, 100)
    if hundreds == 0:
        return _italian_under_100(rest)
    if hundreds == 1:
        prefix = "cento"
    else:
        prefix = _UNITS[hundreds] + "cento"
    if rest == 0:
        return prefix
    rest_word = _italian_under_100(rest)
    if rest_word.startswith("o"):
        prefix = prefix[:-1]
    return prefix + rest_word


def italian_cardinal(number: int) -> str:
    if number < 0:
        return "meno " + italian_cardinal(-number)
    if number == 0:
        return "zero"
    parts: list[str] = []
    remaining = number
    for scale, singular, plural in (
        (1_000_000_000, "miliardo", "miliardi"),
        (1_000_000, "milione", "milioni"),
    ):
        count, remaining = divmod(remaining, scale)
        if count:
            if count == 1:
                parts.append("un " + singular)
            else:
                parts.append(italian_cardinal(count) + " " + plural)
    if remaining >= 1000:
        thousands, rest = divmod(remaining, 1000)
        if thousands == 1:
            chunk = "mille"
        else:
            chunk = _italian_under_1000(thousands) + "mila"
        if rest:
            chunk += _italian_under_1000(rest)
        parts.append(chunk)
    elif remaining:
        parts.append(_italian_under_1000(remaining))
    result = " ".join(parts)
    last_word = result.rsplit(" ", 1)[-1]
    if last_word != "tre" and last_word.endswith("tre"):
        result = result[:-3] + "tré"
    return result


def italian_ordinal(number: int) -> str:
    if number <= 0:
        return "zero"
    if number == 1_000_000:
        return "milionesimo"
    if number == 1_000_000_000:
        return "miliardesimo"
    if number in _ORDINAL_SPECIAL:
        return _ORDINAL_SPECIAL[number]
    cardinal = italian_cardinal(number)
    if cardinal.endswith("tré"):
        return cardinal[:-1] + "eesimo"
    if cardinal.endswith("sei"):
        return cardinal + "esimo"
    if cardinal.endswith("dieci"):
        return cardinal[:-5] + "decimo"
    if cardinal.endswith("mila"):
        return cardinal[:-4] + "millesimo"
    if cardinal.endswith("milioni"):
        return cardinal[:-1].replace(" ", "") + "esimo"
    return cardinal[:-1] + "esimo"


def _parse_english_number(tokens: list[str]) -> tuple[int, bool] | None:
    """Return (value, is_ordinal) for a valid English number phrase."""
    if not tokens:
        return None
    words = [token.lower() for token in tokens if token.lower() != "and"]
    if not words:
        return None

    ordinal_index = -1
    for index, word in enumerate(words):
        if word in _EN_ORDINALS:
            if index != len(words) - 1:
                return None
            ordinal_index = index

    total = 0
    current = 0
    last_kind: str | None = None
    for index, word in enumerate(words):
        is_ordinal = index == ordinal_index
        if word in _EN_ORDINALS:
            value, kind = _EN_ORDINALS[word]
        elif word in _EN_UNITS:
            value, kind = _EN_UNITS[word], "unit"
        elif word in _EN_TEENS:
            value, kind = _EN_TEENS[word], "teen"
        elif word in _EN_TENS:
            value, kind = _EN_TENS[word], "tens"
        elif word == "hundred":
            value, kind = 100, "hundred"
        elif word in ("thousand", "million", "billion"):
            value, kind = _EN_SCALES[word], "scale"
        else:
            return None

        if kind in ("unit", "teen"):
            if last_kind in ("unit", "teen", "tens"):
                if not (last_kind == "tens" and kind == "unit" and value in range(1, 10)):
                    return None
            if value == 0 and last_kind is not None:
                return None
            current += value
            last_kind = kind
        elif kind == "tens":
            if last_kind in ("unit", "teen", "tens"):
                return None
            current += value
            last_kind = "tens"
        elif kind == "hundred":
            if last_kind == "hundred" or current >= 100:
                return None
            current = max(current, 1) * 100
            last_kind = "hundred"
        else:  # scale
            if not current:
                if last_kind == "scale":
                    return None
                current = 1
            total += current * value
            current = 0
            last_kind = "scale"

    return total + current, ordinal_index >= 0


def _match_case(source: str, result: str) -> str:
    if source.isupper() and len(source) > 1:
        return result.upper()
    if source[:1].isupper():
        return result[:1].upper() + result[1:]
    return result


def _single_italian_word(word: str) -> str | None:
    low = word.lower()
    if low == "and":
        return "e"
    if low in _EN_ORDINALS:
        return italian_ordinal(_EN_ORDINALS[low][0])
    if low in _EN_UNITS:
        return italian_cardinal(_EN_UNITS[low])
    if low in _EN_TEENS:
        return italian_cardinal(_EN_TEENS[low])
    if low in _EN_TENS:
        return italian_cardinal(_EN_TENS[low])
    if low in _EN_SCALES:
        return italian_cardinal(_EN_SCALES[low])
    return None


def _replace_english_numbers(text: str, complete: bool) -> str:
    def replace_match(match: re.Match[str]) -> str:
        raw = match.group(0)
        if not complete and match.end() == len(text):
            # Wait for the next streamed chunk before rewriting a trailing word.
            return raw
        tokens = [token for token in re.split(r"[ \t-]+", raw) if token]
        parsed = _parse_english_number(tokens)
        if parsed is not None:
            value, is_ordinal = parsed
            italian = italian_ordinal(value) if is_ordinal else italian_cardinal(value)
            return _match_case(raw, italian)
        # Invalid/compound phrase: still translate individual number words.
        parts: list[str] = []
        for token in re.split(r"([ \t-]+)", raw):
            if not token:
                continue
            if re.fullmatch(r"[ \t-]+", token):
                parts.append(" ")
                continue
            mapped = _single_italian_word(token)
            parts.append(_match_case(token, mapped) if mapped is not None else token)
        return re.sub(r" +", " ", "".join(parts)).strip()

    return _EN_NUMBER_RE.sub(replace_match, text)


_ARITH_UNITS = {
    "zero": 0,
    "uno": 1,
    "due": 2,
    "tre": 3,
    "quattro": 4,
    "cinque": 5,
    "sei": 6,
    "sette": 7,
    "otto": 8,
    "nove": 9,
}
_ARITH_TEENS = {
    "dieci": 10,
    "undici": 11,
    "dodici": 12,
    "tredici": 13,
    "quattordici": 14,
    "quindici": 15,
    "sedici": 16,
    "diciassette": 17,
    "diciotto": 18,
    "diciannove": 19,
}
_ARITH_TENS = (
    ("venti", 20),
    ("trenta", 30),
    ("quaranta", 40),
    ("cinquanta", 50),
    ("sessanta", 60),
    ("settanta", 70),
    ("ottanta", 80),
    ("novanta", 90),
)
_ARITH_HUNDREDS = (
    ("novecento", 900),
    ("ottocento", 800),
    ("settecento", 700),
    ("seicento", 600),
    ("cinquecento", 500),
    ("quattrocento", 400),
    ("trecento", 300),
    ("duecento", 200),
    ("cento", 100),
)
_ARITH_SCALES = {
    "milione": 1_000_000,
    "milioni": 1_000_000,
    "miliardo": 1_000_000_000,
    "miliardi": 1_000_000_000,
}
_ARITH_TOKEN_RE = re.compile(r"[^\W\d_]+|\d+(?:[.,]\d+)*|[+\-*×÷/=]")


class _ArithmeticToken(NamedTuple):
    raw: str
    norm: str
    start: int
    end: int
    kind: str


class _ParsedNumber(NamedTuple):
    value: float
    end_index: int
    start: int
    finish: int
    is_digits: bool


def _normalize_arithmetic_word(word: str) -> str:
    text = unicodedata.normalize("NFD", word.lower())
    return "".join(ch for ch in text if not unicodedata.combining(ch))


def _italian_under_100_from_word(word: str) -> float | None:
    if word in _ARITH_UNITS:
        return float(_ARITH_UNITS[word])
    if word in _ARITH_TEENS:
        return float(_ARITH_TEENS[word])
    for tens_word, tens_value in _ARITH_TENS:
        if word == tens_word:
            return float(tens_value)
        if word.startswith(tens_word):
            rest = word[len(tens_word):]
            if rest in _ARITH_UNITS and _ARITH_UNITS[rest] > 0:
                return float(tens_value + _ARITH_UNITS[rest])
        stem = tens_word[:-1]
        if word.startswith(stem):
            rest = word[len(stem):]
            if rest in ("uno", "otto"):
                return float(tens_value + _ARITH_UNITS[rest])
    return None


def _italian_under_1000_from_word(word: str) -> float | None:
    small = _italian_under_100_from_word(word)
    if small is not None:
        return small
    for prefix, value in _ARITH_HUNDREDS:
        if word == prefix:
            return float(value)
        if word.startswith(prefix):
            rest = word[len(prefix):]
            parsed = _italian_under_100_from_word(rest)
            if parsed is not None:
                return float(value) + parsed
        stem = prefix[:-1]
        if word.startswith(stem):
            rest = word[len(stem):]
            if rest.startswith("o"):
                parsed = _italian_under_100_from_word(rest)
                if parsed is not None:
                    return float(value) + parsed
    return None


def _italian_word_value(word: str) -> float | None:
    if word == "mille":
        return 1000.0
    if word.startswith("mille"):
        rest = word[5:]
        if not rest:
            return 1000.0
        parsed = _italian_under_1000_from_word(rest)
        if parsed is not None:
            return 1000.0 + parsed
    mila_index = word.find("mila")
    if mila_index > 0:
        left = word[:mila_index]
        right = word[mila_index + 4:]
        left_value = _italian_under_1000_from_word(left)
        if left_value is not None:
            if not right:
                return left_value * 1000
            right_value = _italian_under_1000_from_word(right)
            if right_value is not None:
                return left_value * 1000 + right_value
    return _italian_under_1000_from_word(word)


def _tokenize_arithmetic(text: str) -> list[_ArithmeticToken]:
    tokens: list[_ArithmeticToken] = []
    for match in _ARITH_TOKEN_RE.finditer(text):
        raw = match.group(0)
        if raw[0].isdigit():
            kind = "number"
        elif raw.isalpha():
            kind = "word"
        else:
            kind = "symbol"
        tokens.append(
            _ArithmeticToken(
                raw=raw,
                norm=_normalize_arithmetic_word(raw) if kind == "word" else raw,
                start=match.start(),
                end=match.end(),
                kind=kind,
            )
        )
    return tokens


def _only_arithmetic_space(text: str, end: int, start: int) -> bool:
    return text[end:start].strip() == ""


def _parse_arithmetic_number_token(raw: str) -> float | None:
    if re.fullmatch(r"\d{1,3}(?:\.\d{3})+", raw):
        return float(raw.replace(".", ""))
    if re.fullmatch(r"\d+(?:,\d+)?", raw):
        return float(raw.replace(",", "."))
    if re.fullmatch(r"\d+(?:\.\d+)?", raw):
        return float(raw)
    return None


def _parse_arithmetic_number(
    tokens: list[_ArithmeticToken],
    index: int,
    text: str,
) -> _ParsedNumber | None:
    token = tokens[index]
    if token.kind == "number":
        value = _parse_arithmetic_number_token(token.raw)
        if value is None:
            return None
        next_token = tokens[index + 1] if index + 1 < len(tokens) else None
        if next_token and next_token.start == token.end and next_token.kind == "word":
            return None
        return _ParsedNumber(value, index + 1, token.start, token.end, True)
    if token.kind != "word":
        return None
    total = 0.0
    current = 0.0
    pos = index
    consumed = False
    finish = token.end
    while pos < len(tokens):
        item = tokens[pos]
        if item.kind != "word":
            break
        if pos > index:
            previous = tokens[pos - 1]
            if not _only_arithmetic_space(text, previous.end, item.start):
                break
        word = item.norm
        if word in _ARITH_SCALES:
            scale = _ARITH_SCALES[word]
            count = current if current else 1.0
            total += count * scale
            current = 0.0
            consumed = True
            finish = item.end
            pos += 1
            continue
        value: float | None = None
        if word == "un":
            next_token = tokens[pos + 1] if pos + 1 < len(tokens) else None
            if (
                next_token
                and next_token.kind == "word"
                and _only_arithmetic_space(text, item.end, next_token.start)
                and next_token.norm in _ARITH_SCALES
            ):
                value = 1.0
        else:
            value = _italian_word_value(word)
        if value is None:
            break
        current += value
        consumed = True
        finish = item.end
        pos += 1
    if not consumed:
        return None
    return _ParsedNumber(total + current, pos, token.start, finish, False)


def _parse_arithmetic_operator(
    tokens: list[_ArithmeticToken],
    index: int,
    text: str,
) -> tuple[str, int, int] | None:
    token = tokens[index]
    if token.kind == "symbol":
        if token.raw == "+":
            op = "+"
        elif token.raw == "-":
            op = "-"
        elif token.raw in ("*", "×"):
            op = "*"
        elif token.raw in ("/", "÷"):
            op = "/"
        else:
            return None
        return op, index + 1, token.end
    if token.kind != "word":
        return None
    word = token.norm
    if word == "piu":
        return "+", index + 1, token.end
    if word == "meno":
        return "-", index + 1, token.end
    if word in ("per", "volte"):
        return "*", index + 1, token.end
    if word in ("diviso", "fratto"):
        next_token = tokens[index + 1] if index + 1 < len(tokens) else None
        if (
            word == "diviso"
            and next_token
            and next_token.kind == "word"
            and next_token.norm == "per"
            and _only_arithmetic_space(text, token.end, next_token.start)
        ):
            return "/", index + 2, next_token.end
        return "/", index + 1, token.end
    if word in ("moltiplicato", "moltiplicata"):
        next_token = tokens[index + 1] if index + 1 < len(tokens) else None
        if (
            next_token
            and next_token.kind == "word"
            and next_token.norm == "per"
            and _only_arithmetic_space(text, token.end, next_token.start)
        ):
            return "*", index + 2, next_token.end
        return "*", index + 1, token.end
    if token.raw in ("x", "X"):
        return "*", index + 1, token.end
    return None


def _parse_arithmetic_connector(
    tokens: list[_ArithmeticToken],
    index: int,
    text: str,
) -> tuple[int, int] | None:
    token = tokens[index]
    if token.kind == "symbol" and token.raw == "=":
        return index + 1, token.end
    if token.kind != "word":
        return None
    raw_lower = token.raw.lower()
    word = token.norm
    end_index = index + 1
    finish = token.end

    def consume_word(expected: str) -> bool:
        nonlocal end_index, finish
        if end_index >= len(tokens):
            return False
        next_token = tokens[end_index]
        if (
            next_token.kind == "word"
            and next_token.norm == expected
            and _only_arithmetic_space(text, finish, next_token.start)
        ):
            end_index += 1
            finish = next_token.end
            return True
        return False

    if word in ("uguale", "uguali", "equivale", "equivalgono"):
        consume_word("a")
        return end_index, finish
    if word in ("e", "da"):
        if raw_lower in ("è", "dà"):
            return end_index, finish
        if word == "e" and end_index < len(tokens):
            next_token = tokens[end_index]
            if (
                next_token.kind == "word"
                and next_token.norm in ("uguale", "uguali")
                and _only_arithmetic_space(text, finish, next_token.start)
            ):
                end_index += 1
                finish = next_token.end
                consume_word("a")
                return end_index, finish
        return None
    if word in ("fa", "fanno", "sono", "risulta", "risultano", "vale"):
        return end_index, finish
    return None


def _format_arithmetic_digits(value: float) -> str:
    if value == int(value):
        return str(int(value))
    rounded = round(value, 9)
    text = f"{rounded:.9f}".rstrip("0").rstrip(".")
    return text.replace(".", ",")


def _fix_italian_arithmetic(text: str, complete: bool) -> str:
    tokens = _tokenize_arithmetic(text)
    if not tokens:
        return text
    replacements: list[tuple[int, int, str]] = []
    index = 0
    while index < len(tokens):
        left = _parse_arithmetic_number(tokens, index, text)
        if left is None:
            index += 1
            continue
        cursor = left.end_index
        if cursor >= len(tokens) or not _only_arithmetic_space(text, left.finish, tokens[cursor].start):
            index = left.end_index
            continue
        operator = _parse_arithmetic_operator(tokens, cursor, text)
        if (
            operator is None
            or operator[1] >= len(tokens)
            or not _only_arithmetic_space(text, operator[2], tokens[operator[1]].start)
        ):
            index = left.end_index
            continue
        right = _parse_arithmetic_number(tokens, operator[1], text)
        if right is None:
            index = left.end_index
            continue
        cursor = right.end_index
        if cursor >= len(tokens) or not _only_arithmetic_space(text, right.finish, tokens[cursor].start):
            index = left.end_index
            continue
        connector = _parse_arithmetic_connector(tokens, cursor, text)
        if (
            connector is None
            or connector[0] >= len(tokens)
            or not _only_arithmetic_space(text, connector[1], tokens[connector[0]].start)
        ):
            index = left.end_index
            continue
        result = _parse_arithmetic_number(tokens, connector[0], text)
        if result is None:
            index = left.end_index
            continue
        if not complete and result.finish == len(text):
            index = result.end_index
            continue
        if operator[0] == "+":
            expected = left.value + right.value
        elif operator[0] == "-":
            expected = left.value - right.value
        elif operator[0] == "*":
            expected = left.value * right.value
        elif right.value == 0:
            index = result.end_index
            continue
        else:
            expected = left.value / right.value
        if expected != expected or expected in (float("inf"), float("-inf")):
            index = result.end_index
            continue
        delta = abs(result.value - expected)
        tolerance = max(1e-9, abs(expected) * 1e-9)
        if delta <= tolerance:
            index = result.end_index
            continue
        replacement: str | None = None
        if result.is_digits:
            replacement = _format_arithmetic_digits(expected)
        elif expected == int(expected) and abs(expected) <= 1_000_000_000:
            replacement = italian_cardinal(int(expected))
        if replacement is None:
            index = result.end_index
            continue
        source = text[result.start:result.finish]
        replacements.append((result.start, result.finish, _match_case(source, replacement)))
        index = result.end_index
    if not replacements:
        return text
    parts: list[str] = []
    last = 0
    for start, end, replacement in replacements:
        parts.append(text[last:start])
        parts.append(replacement)
        last = end
    parts.append(text[last:])
    return "".join(parts)


_MIXED_WORD_RE = re.compile(r"[^\W\d_]+")
_MIXED_GAP_RE = re.compile(r"^(?:[ \t]+|[ \t]*-[ \t]*)$")


class _MixedComponent(NamedTuple):
    raw: str
    value: int
    kind: str
    english: bool
    ordinal: bool
    start: int
    end: int


def _english_number_component(word: str) -> tuple[int, str, bool] | None:
    low = word.lower()
    if low in _EN_UNITS:
        return _EN_UNITS[low], "unit", False
    if low in _EN_TEENS:
        return _EN_TEENS[low], "teen", False
    if low in _EN_TENS:
        return _EN_TENS[low], "tens", False
    if low == "hundred":
        return 100, "hundred", False
    if low in ("thousand", "million", "billion"):
        return _EN_SCALES[low], "scale", False
    if low in _EN_ORDINALS:
        value, kind = _EN_ORDINALS[low]
        return value, kind, True
    return None


def _italian_number_component(word: str) -> tuple[int, str] | None:
    value = _italian_word_value(_normalize_arithmetic_word(word))
    if value is None or not value.is_integer():
        return None
    number = int(value)
    if number < 0 or number > 1_000_000_000:
        return None
    if number < 10:
        kind = "unit"
    elif number < 20:
        kind = "teen"
    elif number < 100:
        kind = "tens" if number % 10 == 0 else "compound"
    elif number < 1000:
        kind = "it_hundred"
    else:
        kind = "it_scale"
    return number, kind


def _segment_token_components(
    token: str,
) -> tuple[list[_MixedComponent], str] | None:
    english = _english_number_component(token)
    if english is not None:
        value, kind, ordinal = english
        return (
            [_MixedComponent(token, value, kind, True, ordinal, 0, len(token))],
            "english",
        )
    italian = _italian_number_component(token)
    if italian is not None:
        value, kind = italian
        return (
            [_MixedComponent(token, value, kind, False, False, 0, len(token))],
            "italian",
        )

    length = len(token)
    memo: dict[int, list[_MixedComponent] | None] = {}

    def solve(pos: int) -> list[_MixedComponent] | None:
        if pos == length:
            return []
        if pos in memo:
            return memo[pos]
        for end in range(length, pos, -1):
            piece = token[pos:end]
            parsed = _english_number_component(piece)
            if parsed is None:
                continue
            rest = solve(end)
            if rest is None:
                continue
            value, kind, ordinal = parsed
            result = [_MixedComponent(piece, value, kind, True, ordinal, pos, end), *rest]
            memo[pos] = result
            return result
        for end in range(length, pos, -1):
            piece = token[pos:end]
            parsed = _italian_number_component(piece)
            if parsed is None:
                continue
            rest = solve(end)
            if rest is None:
                continue
            value, kind = parsed
            result = [_MixedComponent(piece, value, kind, False, False, pos, end), *rest]
            memo[pos] = result
            return result
        memo[pos] = None
        return None

    components = solve(0)
    if components is None or not any(component.english for component in components):
        return None
    return components, "mixed"


def _parse_mixed_number_components(
    components: list[_MixedComponent],
) -> tuple[int, bool] | None:
    if not components:
        return None
    total = 0
    current = 0
    last_kind: str | None = None
    has_ordinal = False
    for index, component in enumerate(components):
        if component.ordinal:
            if index != len(components) - 1:
                return None
            has_ordinal = True
        value = component.value
        kind = component.kind
        if kind in ("unit", "teen"):
            if last_kind in ("unit", "teen", "tens", "compound"):
                if not (last_kind == "tens" and kind == "unit" and 1 <= value <= 9):
                    return None
            if value == 0 and last_kind is not None:
                return None
            current += value
            last_kind = kind
        elif kind == "tens":
            if last_kind in ("unit", "teen", "tens", "compound"):
                return None
            current += value
            last_kind = "tens"
        elif kind == "compound":
            if last_kind not in (None, "hundred", "it_hundred", "scale", "it_scale"):
                return None
            current += value
            last_kind = "compound"
        elif kind == "hundred":
            if last_kind in ("hundred", "it_hundred", "compound") or current >= 100:
                return None
            current = max(current, 1) * 100
            last_kind = "hundred"
        elif kind == "scale":
            if not current:
                if last_kind in ("scale", "it_scale"):
                    return None
                current = 1
            total += current * value
            current = 0
            last_kind = "scale"
        elif kind == "it_hundred":
            if last_kind in ("unit", "teen", "tens", "compound", "hundred", "it_hundred"):
                return None
            current += value
            last_kind = "it_hundred"
        elif kind == "it_scale":
            if last_kind is not None:
                return None
            total += value
            current = 0
            last_kind = "it_scale"
        else:
            return None
    result = total + current
    if result < 0:
        return None
    return result, has_ordinal


def _replace_mixed_numbers(text: str, complete: bool) -> str:
    entries: list[tuple[int, int, list[_MixedComponent] | None, str | None]] = []
    for match in _MIXED_WORD_RE.finditer(text):
        segmented = _segment_token_components(match.group(0))
        entries.append(
            (match.start(), match.end(), segmented[0] if segmented else None, segmented[1] if segmented else None)
        )

    replacements: list[tuple[int, int, str]] = []
    index = 0
    while index < len(entries):
        start, end, components, kind = entries[index]
        if components is None or kind is None:
            index += 1
            continue
        run = [(start, end, components, kind)]
        index += 1
        while index < len(entries):
            next_start, next_end, next_components, next_kind = entries[index]
            gap = text[run[-1][1]:next_start]
            if next_components is None or next_kind is None or not _MIXED_GAP_RE.fullmatch(gap):
                break
            run.append((next_start, next_end, next_components, next_kind))
            index += 1

        run_start = run[0][0]
        run_end = run[-1][1]
        kinds = [entry[3] for entry in run]
        all_english = all(run_kind == "english" for run_kind in kinds)
        all_italian = all(run_kind == "italian" for run_kind in kinds)
        if all_english or (all_italian and len(run) == 1):
            continue
        if not complete and run_end == len(text):
            continue

        flat: list[tuple[_MixedComponent, int]] = []
        for token_start, _token_end, token_components, _token_kind in run:
            for component in token_components:
                flat.append((component, token_start))
        parsed = _parse_mixed_number_components([component for component, _ in flat])
        source = text[run_start:run_end]
        if parsed is not None:
            value, ordinal = parsed
            if value > 1_000_000_000:
                continue
            replacement = italian_ordinal(value) if ordinal else italian_cardinal(value)
            replacement = _match_case(source, replacement)
            if replacement != source:
                replacements.append((run_start, run_end, replacement))
            continue

        pieces: list[str] = []
        for component, token_start in flat:
            raw = text[token_start + component.start:token_start + component.end]
            if component.english:
                mapped = (
                    italian_ordinal(component.value)
                    if component.ordinal
                    else _single_italian_word(raw)
                )
                if mapped is None:
                    mapped = raw
                pieces.append(_match_case(raw, mapped))
            else:
                pieces.append(raw)
        replacement = " ".join(piece for piece in pieces if piece)
        if replacement != source:
            replacements.append((run_start, run_end, replacement))

    if not replacements:
        return text
    parts: list[str] = []
    last = 0
    for start, end, replacement in replacements:
        parts.append(text[last:start])
        parts.append(replacement)
        last = end
    parts.append(text[last:])
    return "".join(parts)


def _fix_accents(text: str) -> str:
    def replace_match(match: re.Match[str]) -> str:
        source = match.group(0)
        if source.lower() in _LOWERCASE_ONLY_FIXES and source != source.lower():
            return source
        replacement = _ACCENT_FIXES.get(source.lower())
        return _match_case(source, replacement) if replacement is not None else source

    text = _ACCENT_RE.sub(replace_match, text)
    # "c'e" (there is) always takes a grave accent on the verb.
    return re.sub(
        r"(?<![\w])([cC])'e(?![\w])",
        lambda match: match.group(1) + "'è",
        text,
    )


def _protect_tokens(text: str) -> tuple[str, list[str]]:
    tokens: list[str] = []

    def replace_match(match: re.Match[str]) -> str:
        raw = match.group(0)
        suffix_match = _TRAILING_PUNCT_RE.search(raw)
        suffix = suffix_match.group(0) if suffix_match else ""
        token = raw[: len(raw) - len(suffix)] if suffix else raw
        if not token:
            return raw
        placeholder = f"\ue000{len(tokens)}\ue001"
        tokens.append(token)
        return placeholder + suffix

    return _PROTECTED_RE.sub(replace_match, text), tokens


def _restore_tokens(text: str, tokens: list[str]) -> str:
    if not tokens:
        return text
    return _PLACEHOLDER_RE.sub(lambda match: tokens[int(match.group(1))], text)


def _space_text(text: str) -> str:
    text = unicodedata.normalize("NFC", text)
    text = re.sub(r"\s+", " ", text)
    text = re.sub(r" +([,.;:!?…\)\]])", r"\1", text)
    text = re.sub(r"([\(\[«]) +", r"\1", text)
    text = re.sub(r"(" + _LETTER + r") *['’] *(?=" + _LETTER + r")", r"\1'", text)
    text = re.sub(r"([,;:])(?=" + _LETTER + r")", r"\1 ", text)
    text = re.sub(r"([.!?…]+)(?=" + _LETTER + r")", r"\1 ", text)
    text = re.sub(r"([\)\]])(?=" + _LETTER + r")", r"\1 ", text)
    text = re.sub(r" {2,}", " ", text)
    return text


_WORD_CHAR_RE = re.compile(r"[^\W_]")


def join_italian_chunks(previous: str, next_fragment: str) -> str:
    """Join streamed fragments, restoring a missing leading word space."""
    if not previous:
        return next_fragment
    if not next_fragment:
        return previous
    last = previous[-1]
    first = next_fragment[0]
    if not _WORD_CHAR_RE.match(last) or not _WORD_CHAR_RE.match(first):
        return previous + next_fragment
    if last.isdigit() and first.isdigit():
        return previous + next_fragment
    return f"{previous} {next_fragment}"


def normalize_italian_spacing(text: str) -> str:
    """NFC, whitespace and punctuation spacing without touching words."""
    text = unicodedata.normalize("NFC", text)
    masked, tokens = _protect_tokens(text)
    return _restore_tokens(_space_text(masked), tokens)


def normalize_italian_text(text: str, *, complete: bool = True) -> str:
    text = unicodedata.normalize("NFC", text)
    masked, tokens = _protect_tokens(text)
    masked = _space_text(masked)
    masked = _fix_accents(masked)
    masked = _replace_mixed_numbers(masked, complete)
    masked = _replace_english_numbers(masked, complete)
    masked = _fix_italian_arithmetic(masked, complete)
    masked = _space_text(masked)
    return _restore_tokens(masked, tokens)
