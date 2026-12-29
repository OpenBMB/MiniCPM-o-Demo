import assert from "node:assert/strict";
import { Orchard, duration, parseAim } from "../cases/fruit/game.ts";
import { onArc } from "../cases/fruit/motion.ts";

assert.deepEqual(
  parseAim("120 45 193 210", "box"),
  parseAim("<box>120 45 193 210</box>", "box"),
);
for (const raw of [
  "1 2 3 4 5",
  "1 2 3",
  "1 2 3 4</box>",
  "<box>1 2 3 4",
  "1 2 3 1001",
  "1 2 1 4",
]) {
  assert.equal(parseAim(raw, "box"), undefined);
}

assert.deepEqual(parseAim("pyautogui.click(x=0, y=1000)", "point"), {
  x: 0,
  y: 1000,
});
assert.deepEqual(parseAim("<box>120 45 193 210</box>", "box"), {
  x: 156.5,
  y: 127.5,
  box: [120, 45, 193, 210],
});
for (const raw of [
  "game inspect",
  "game slice 1",
  "<box>5 8 10 4</box>",
  "pyautogui.click(x=1, y=1001)",
  "pyautogui.click(x=1, y=2); exit()",
  "pyautogui.click(x=23, y=42",
  "pyautogui.click(x=11, y=15, y=18)",
]) {
  assert.equal(parseAim(raw, "point"), undefined);
  assert.equal(parseAim(raw, "box"), undefined);
}
for (const mode of ["point", "box"]) {
  const g = new Orchard(true, mode);
  const [f] = g.fruits;
  const raw =
    mode === "point"
      ? "pyautogui.click(x=210, y=109)"
      : "<box>200 100 220 118</box>";
  g.hitTest = ({ x, y }) => (x === 210 && y === 109 ? f : undefined);
  assert.equal((await g.run("game slice " + f.id, 500)).content, "无效命令");
  assert.equal((await g.run("game inspect", 600)).content, "无效命令");
  assert.equal((await g.run(raw, 800)).content, "命中");
  assert.equal((await g.run(raw, 801)).content, "未命中");
  assert.equal(g.cuts, 1);
}
const game = new Orchard();
const first = await game.run("game inspect", 0);
assert.equal(game.score, 0);
assert.equal(game.fruits.length, 6);
assert.equal(new Set(game.fruits.map((f) => f.id)).size, 6);
for (const f of game.fruits)
  assert.ok(first.content.includes(f.id + "号" + f.color + "色" + f.name));
const [a, b, c] = game.fruits;
for (const ids of [
  [a.id, b.id],
  [a.id, a.id],
]) {
  const invalid = await game.run("game slice " + ids.join(" "), 500);
  assert.equal(invalid.ok, false);
  assert.deepEqual(invalid.entry.hit, []);
  assert.equal(game.cuts, 0);
  assert.equal(game.score, 0);
}
for (const [i, fruit] of [a, b, c].entries()) {
  const cut = await game.run("game slice " + fruit.id, 1000 + i * 500);
  assert.equal(cut.ok, true);
  assert.deepEqual(cut.entry.hit, [fruit]);
  assert.equal(game.cuts, i + 1);
  assert.equal(game.fruits.length, 6);
}
assert.match(
  (await game.run("game slice " + a.id, 2500)).entry.result,
  /已失效/,
);
const stale = game.fruits[0];
assert.equal((await game.run("game slice " + stale.id, 16000)).ok, false);
const current = game.fruits[0].id;
for (const cmd of [
  "game slice",
  "game inspect; pwd",
  "game slice " + current + " && echo bad",
  "",
  null,
  true,
  "game slice -1",
  "game slice 123.4",
]) {
  assert.equal((await game.run(cmd, 16000)).ok, false);
}
assert.equal(game.cuts, 3);
assert.equal((await game.run("game slice " + current, duration)).ok, false);
assert.equal(game.cuts, 3);
assert.equal(game.score, a.points + b.points + c.points);
const visual = new Orchard(true);
for (const { arc } of visual.fruits) {
  const start = onArc(arc, 0);
  const high = onArc(arc, arc.rise / arc.curve);
  const end = onArc(arc, 1);
  assert.ok(start.y >= 1.2 - 1e-9 && start.dy < 0);
  assert.ok(high.y >= 0.19 && high.y < start.y && Math.abs(high.dy) < 1e-9);
  assert.ok(end.y >= 1.2 - 1e-9 && end.dy > 0);
  assert.ok(Math.abs(end.x - start.x) >= 0.18 - 1e-9);
  assert.ok(
    [start, high, end].every((p) => p.x >= 0.12 - 1e-9 && p.x <= 0.88 + 1e-9),
  );
}
assert.ok(new Orchard(true, "still").fruits.every((f) => !f.arc));
const [one, two] = visual.fruits;
assert.equal((await visual.run("game inspect", 0)).content, "无效命令");
assert.equal(visual.run("game slice " + one.id, 0).content, "未命中");
assert.equal(visual.run("game slice " + one.id, 1200).content, "命中");
assert.notEqual(visual.fruits.find((f) => f.slot === one.slot).arc, one.arc);
const mixed = await visual.run("game slice " + two.id + " " + two.id, 1500);
assert.equal(mixed.content, "无效命令");
assert.deepEqual(mixed.entry.hit, []);
assert.equal(visual.cuts, 1);
assert.equal(visual.score, one.points);
assert.equal((await visual.run("game slice " + two.id, 1800)).content, "命中");
const [mine, other] = visual.fruits;
const before = visual.history.length;
assert.equal(visual.playerCut(mine, 1850), true);
assert.equal(visual.playerCut(mine, 1851), false);
assert.equal(visual.playerScore, mine.points);
assert.equal(visual.playerCuts, 1);
assert.equal(visual.history.length, before);
assert.equal(visual.score, one.points + two.points);
assert.equal(
  (await visual.run("game slice " + mine.id, 1900)).content,
  "未命中",
);
visual.covered = true;
assert.equal(
  (await visual.run("game slice " + other.id, 1950)).content,
  "命中",
);
assert.equal(visual.playerCut(visual.fruits[0], duration), false);
assert.equal(
  (await visual.run("game slice " + one.id, 2000)).content,
  "未命中",
);
assert.equal(
  (await visual.run("game slice " + one.id, duration)).content,
  "本局已结束",
);
const batch = new Orchard(true);
const targets = batch.fruits.slice(0, 4);
const command = "game slice " + targets.map((f) => f.id).join(" ");
const now = 1200;
// Score, receipt and all four effects are available in the same call stack.
const result = batch.run(command, now);
assert.equal(result.content, "命中");
assert.deepEqual(result.entry.hit, targets);
assert.equal(
  batch.score,
  targets.reduce((sum, f) => sum + f.points, 0),
);
assert.equal(batch.cuts, 4);
assert.deepEqual(
  batch.effects.map((f) => f.ms),
  [now, now, now, now],
);
assert.equal(batch.run(command, now).content, "未命中");
assert.equal(batch.cuts, 4);
assert.equal(batch.run("game slice 1 2 3 4 5", now).content, "无效命令");

const [taken, expired, fresh, last] = batch.fruits;
const next = now + 1200;
assert.equal(batch.playerCut(taken, next - 1), true);
expired.expires = next;
const mixedBatch = batch.run(
  "game slice " + [taken, expired, fresh, last].map((f) => f.id).join(" "),
  next,
);
assert.equal(mixedBatch.content, "部分命中");
assert.deepEqual(mixedBatch.entry.hit, [fresh, last]);
assert.equal(batch.playerScore, taken.points);
assert.equal(batch.cuts, 6);
assert.deepEqual(
  batch.effects.slice(-2).map((e) => e.ms),
  [next, next],
);
// The visual single mode accepts all six IDs, but acts immediately on the
// first choice only. A stale choice never becomes a different cut.
const single = new Orchard(true, undefined, true);
const original = single.fruits.slice();
const slice = (fruits) => "game slice " + fruits.map((f) => f.id).join(" ");
const six = slice(original);
assert.equal(single.run(six + " 500", now).content, "无效命令");
assert.equal(
  single.run(slice([original[1], original[1]]), now).content,
  "无效命令",
);
assert.equal(single.run(six, 0).content, "未命中");
const opening = single.run(six, now);
assert.equal(opening.content, "部分命中");
assert.deepEqual(opening.entry.hit, [original[0]]);
assert.deepEqual(
  single.effects.map((f) => f.ms),
  [now],
);
assert.equal(single.run(six, now).content, "未命中");
assert.equal(single.playerCut(original[2], now), true);
const afterPlayer = single.run(slice(original.slice(2)), now);
assert.deepEqual(afterPlayer.entry.hit, []);
assert.equal(single.cuts, 1);
for (const i of [1, 3]) {
  const step = single.run(slice([original[i]]), now);
  assert.equal(step.content, "命中");
  assert.deepEqual(step.entry.hit, [original[i]]);
}
assert.deepEqual(single.run(slice(original.slice(4)), now).entry.hit, [
  original[4],
]);
assert.equal(single.run(slice(original.slice(5)), now).content, "未命中");
assert.equal(single.cuts, 4);
assert.equal(single.playerCut(original[5], now), true);
single.advance(now + 1000);
assert.equal(single.cuts, 4);
assert.equal(single.playerCuts, 2);
assert.equal(
  single.run(slice(single.fruits.slice(0, 1)), now + 1200).content,
  "命中",
);
assert.equal(single.run(six, duration).content, "本局已结束");

const final = new Orchard(true);
const falling = final.fruits[0];
assert.equal(
  final.run("game slice " + falling.id, falling.expires - 1).content,
  "未命中",
);
final.advance(duration - 2000);
const finalCommand =
  "game slice " +
  final.fruits
    .slice(0, 4)
    .map((f) => f.id)
    .join(" ");
assert.equal(final.run(finalCommand, duration - 1).content, "命中");
assert.equal(final.run(finalCommand, duration).content, "本局已结束");
assert.equal(final.cuts, 4);
console.log(
  "Fruit CLI inspection, visual-only feedback, hits, deduplication, expiry, invalid inputs and timeout OK",
);
