import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  italianCardinal,
  italianOrdinal,
  joinItalianChunks,
  normalizeItalianSpacing,
  normalizeItalianText,
  takeItalianSpeechChunks,
} from '../shared/session/italian.ts';
import { conversationLines } from '../shared/session/conversation.ts';
import { EN } from '../../shared/core/i18n-en.js';
import { IT } from '../../shared/core/i18n-it.js';
import { getLang, setLang, t } from '../../shared/core/i18n.js';
import { PRESET_UICARD_IT, PRESET_OPTIONS, defaultPresetId } from '../../uicard/web/quick-settings.js';
import { restampSegments, restampSessionTime, sessionTimeFields } from '../../uicard/web/session-time.js';
import { SYSTEM_PREFIX_IT_NO_THINK, withVideoSlot } from '../../shared/core/system-prefixes.js';
import { unknownCardIdMessage } from '../../uicard/web/card-registry.js';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/italian-normalizer-cases.json', import.meta.url), 'utf8'),
);

for (const row of fixture.text) {
  assert.equal(
    normalizeItalianText(row.input, { complete: row.complete }),
    row.expected,
    `text: ${JSON.stringify(row.input)} (complete=${row.complete})`,
  );
}
for (const row of fixture.spacing) {
  assert.equal(
    normalizeItalianSpacing(row.input),
    row.expected,
    `spacing: ${JSON.stringify(row.input)}`,
  );
}
for (const row of fixture.joining) {
  let joined = '';
  for (const part of row.parts) joined = joinItalianChunks(joined, part);
  assert.equal(joined, row.expected, `joining: ${JSON.stringify(row.parts)}`);
}

// Streaming normalization can leave the space before a translated number
// phrase in its own Unit fragment. Conversation subtitles must keep that
// space instead of gluing "nel" to "diciotto".
const timelineFragments = [
  'La prima capitale',
  " d'Italia fu Torino,",
  ' nel',
  ' ',
  'diciotto sessanta uno.',
];
const timeline = timelineFragments.map((text, index) => ({
  id: `s${index}`,
  kind: 'speech',
  text,
  open: index === timelineFragments.length - 1,
  unitIndex: index,
  speechId: 'speech-1',
}));
assert.deepEqual(
  conversationLines(timeline).map((line) => line.text),
  ["La prima capitale d'Italia fu Torino, nel diciotto sessanta uno."],
);
assert.equal(timeline.map((item) => item.text).join(''), "La prima capitale d'Italia fu Torino, nel diciotto sessanta uno.");

const streamChunks = (parts) => {
  let rest = '';
  const chunks = [];
  for (const part of parts) {
    const joined = normalizeItalianSpacing(joinItalianChunks(rest, part));
    const taken = takeItalianSpeechChunks(joined);
    chunks.push(...taken.chunks);
    rest = taken.rest;
  }
  if (rest) chunks.push(rest);
  return chunks;
};
assert.deepEqual(
  streamChunks([
    ' La squadra',
    ' è stata',
    ' creata da',
    'ModelBest e',
    'OpenBMB.',
  ]),
  ['La squadra è stata creata da ModelBest e OpenBMB.'],
);
assert.deepEqual(
  streamChunks(['Ciao!', ' Ti sento', ' benissimo,', ' sono qui per aiutarti.']),
  ['Ciao! Ti sento benissimo,', 'sono qui per aiutarti.'],
);
assert.deepEqual(
  streamChunks(['Ti sento benissimo,', ' sono qui per aiutarti.']),
  ['Ti sento benissimo,', 'sono qui per aiutarti.'],
);
assert.deepEqual(
  streamChunks(['Ciao!', ' Come stai oggi?']),
  ['Ciao! Come stai oggi?'],
);
const longUnpunctuated =
  'Questa è una frase molto lunga senza punteggiatura che deve essere divisa in più parti per la sintesi vocale';
const split = takeItalianSpeechChunks(longUnpunctuated);
assert.ok(split.chunks.length >= 2, 'long text should split into multiple chunks');
assert.equal(split.chunks[0].length <= 44, true);
assert.equal(
  [...split.chunks, split.rest].filter(Boolean).join(' '),
  longUnpunctuated,
);

assert.equal(italianCardinal(23), 'ventitré');
assert.equal(italianCardinal(23000), 'ventitremila');
assert.equal(italianCardinal(23000000), 'ventitré milioni');
assert.equal(italianOrdinal(23000), 'ventitremillesimo');
assert.equal(normalizeItalianText('La squadra unita ha vinto'), 'La squadra unita ha vinto');
assert.equal(normalizeItalianText('Sara è sara'), 'Sara è sarà');
assert.equal(
  normalizeItalianText('Visita https://example.com/a,b?x=1, scrivi a info@example.com.'),
  'Visita https://example.com/a,b?x=1, scrivi a info@example.com.',
);

// Dictionary parity with the English source dictionary.
const enKeys = Object.keys(EN);
const itKeys = Object.keys(IT);
assert.equal(itKeys.length, enKeys.length, 'IT dictionary key count');
assert.deepEqual(new Set(itKeys), new Set(enKeys), 'IT dictionary keys');
const placeholders = (value) => [...value.matchAll(/\{[A-Za-z0-9_]+\}/g)].map((m) => m[0]).sort();
for (const key of enKeys) {
  const value = IT[key];
  assert.equal(typeof value, 'string', `IT[${JSON.stringify(key)}] type`);
  assert.ok(value.length > 0, `IT[${JSON.stringify(key)}] empty`);
  assert.deepEqual(placeholders(value), placeholders(EN[key]), `placeholders for ${JSON.stringify(key)}`);
  assert.ok(!value.includes('\u2014'), `em dash in IT[${JSON.stringify(key)}]`);
}

setLang('it');
assert.equal(getLang(), 'it');
assert.notEqual(IT['开始对话'], undefined);
assert.equal(t('开始对话'), IT['开始对话']);
assert.equal(t('会话 {n}', { n: 3 }), IT['会话 {n}'].replaceAll('{n}', '3'));
assert.equal(t('missing-key-for-test'), 'missing-key-for-test');

// Italian falls back to English when a key is missing, then to the key itself.
const saved = IT['开始对话'];
delete IT['开始对话'];
try {
  assert.equal(t('开始对话'), EN['开始对话']);
} finally {
  IT['开始对话'] = saved;
}

assert.deepEqual(PRESET_OPTIONS.map((option) => option.id), ['uicard', 'uicard_en', PRESET_UICARD_IT]);
setLang('it');
assert.equal(defaultPresetId(), 'uicard_it');
setLang('en');
assert.equal(defaultPresetId(), 'uicard_en');
setLang('zh');
assert.equal(defaultPresetId(), 'uicard');

const oldMs = Date.UTC(2026, 0, 1, 0, 0, 0);
const newMs = Date.UTC(2026, 0, 2, 3, 4, 5);
const oldFields = sessionTimeFields(oldMs);
const newFields = sessionTimeFields(newMs);
const italianTime = `[Ora attuale della sessione]
${oldFields.localIt}
${oldFields.utcIt}
${oldFields.unixIt}
`;
const expectedItalianTime = `[Ora attuale della sessione]
${newFields.localIt}
${newFields.utcIt}
${newFields.unixIt}
`;
assert.equal(restampSessionTime(italianTime, newMs), expectedItalianTime);
const allOld = [
  oldFields.local,
  oldFields.utc,
  oldFields.unix,
  oldFields.localEn,
  oldFields.utcEn,
  oldFields.unixEn,
].join('\n');
const allNew = [
  newFields.local,
  newFields.utc,
  newFields.unix,
  newFields.localEn,
  newFields.utcEn,
  newFields.unixEn,
].join('\n');
assert.equal(restampSessionTime(allOld, newMs), allNew);
const segments = [{ kind: 'text', text: italianTime }, { kind: 'image', text: 'keep' }];
const restamped = restampSegments(segments, newMs);
assert.equal(restamped[0].text, expectedItalianTime);
assert.deepEqual(restamped[1], segments[1]);
assert.equal(segments[0].text, italianTime);

const italianPrefix = withVideoSlot(SYSTEM_PREFIX_IT_NO_THINK);
assert.ok(italianPrefix.includes("modalità Agent duplex"));
assert.ok(italianPrefix.includes("Nel user_video_slot ricevi un fotogramma del video dell'utente per l'unità corrente."));
assert.ok(italianPrefix.includes("Nel user_audio_slot ricevi il parlato dell'utente per l'unità corrente."));

setLang('it');
assert.ok(unknownCardIdMessage('w9').includes('card_id sconosciuto: w9'));
assert.ok(unknownCardIdMessage('w9').includes('amap_weather'));
setLang('en');
assert.ok(unknownCardIdMessage('w9').startsWith('unknown card_id: w9'));
setLang('zh');
assert.ok(unknownCardIdMessage('w9').includes('unknown card_id: w9'));

console.log('italian-support: ok');
