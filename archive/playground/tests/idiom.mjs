import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Round, draw, deck } from "../cases/idiom/game.ts";
const prompt = readFileSync(
  new URL("../cases/idiom/prompt.txt", import.meta.url),
  "utf8",
);
assert.equal(new Set(deck).size, deck.length);
for (const q of deck) {
  assert.match(q, /^[\u3400-\u9fff]{4}$/);
  assert.notEqual(draw(q), q);
  assert.ok(!prompt.includes(q));
}
const g = new Round(1, "画蛇添足");
assert.deepEqual(g.publicState, { round: 1, board: "____", done: false });
assert.ok(g.confirm("画蛇添足", "1234"));
for (const word of ["____", "画", "画___5", "画_!!", null])
  assert.ok(g.guess(word, "提示"));
assert.equal(g.guess("画龙点睛", "用笔"), undefined);
assert.deepEqual(g.matches, [1]);
assert.equal(g.board, "____");
assert.ok(g.confirm("画龙点睛", "12"));
assert.equal(g.board, "____");
assert.ok(g.confirm("画龙点睛", "11"));
assert.equal(g.confirm("画龙点睛", "1"), undefined);
assert.equal(g.board, "画___");
assert.ok(g.guess("_蛇__", "爬行"));
assert.equal(g.guess("画蛇__", "爬行"), undefined);
assert.ok(g.confirm("画龙点睛", "1"));
assert.equal(g.confirm("画蛇__", "2"), undefined);
assert.equal(g.board, "画蛇__");
g.undo();
assert.equal(g.board, "画___");
assert.equal(g.guess(g.target, "多余动作"), undefined);
assert.equal(g.confirm(g.target, "234"), undefined);
assert.equal(g.done, false);
assert.equal(g.confirm(g.target, "1234"), undefined);
assert.equal(g.done, true);
assert.ok(g.guess("画蛇添足", "重复"));
g.undo();
assert.equal(g.done, false);
const repeat = new Round(2, "一心一意");
repeat.guess("一目十行", "数量");
repeat.confirm("一目十行", "1");
assert.equal(repeat.board, "一___");
repeat.guess("一_一_", "重复");
assert.deepEqual(repeat.matches, [3]);
const combined = new Round(3, "刻舟求剑");
assert.ok(combined.guess("刻舟求剑", "船", "1234"));
combined.guess("刻___", "刀划痕");
assert.ok(combined.guess("刻舟求剑", "落水", "2"));
assert.equal(combined.board, "____");
assert.ok(combined.guess("舟___", "落水", "1"));
assert.equal(combined.board, "____");
assert.equal(combined.guess("刻舟求剑", "落水", "1"), undefined);
assert.equal(combined.board, "刻___");
assert.equal(combined.done, false);
assert.equal(combined.current.word, "刻舟求剑");
combined.undo();
assert.equal(combined.board, "____");
const speech = new Round(4, "对牛弹琴");
assert.equal(speech.hear("对牛"), false);
speech.endUtterance();
assert.equal(speech.hear("弹琴"), false);
assert.ok(speech.confirm("对牛弹琴", "1234"));
assert.equal(speech.hear("是对牛"), false);
assert.equal(speech.hear("弹琴吗？"), true);
speech.guess("对__琴", "给动物演奏");
assert.equal(speech.board, "____");
assert.equal(speech.current.word, "对__琴");
assert.equal(speech.confirm("对牛弹琴", "1234"), undefined);
assert.equal(speech.done, true);
assert.equal(speech.current.word, "对__琴");
console.log(
  deck.length,
  "idioms, partial hits, explicit confirmation, undo and repeated characters OK",
);
