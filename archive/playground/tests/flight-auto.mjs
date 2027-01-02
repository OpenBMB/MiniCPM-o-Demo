import assert from "node:assert/strict";
import {
  Battle,
  duration,
  exitTime,
  defense,
} from "../cases/flight/auto/battle.ts";
const samples = [0.01, 0.1, 0.99, 0.8, 0.4, 0.2];
const b = new Battle(2500, () => samples.shift() ?? 0.5);
assert.equal(b.fire("左", -1), undefined);
assert.equal(b.fire("上", 0).result, "无效");
assert.equal(b.fire("右", 100).result, "落空");
assert.equal(b.fire("左", 101).result, "命中");
assert.equal(b.fire("左", 102).result, "击落");
assert.equal(b.enemy, "右");
assert.equal(b.fire("左", 103).result, "落空");
assert.equal(b.fire("右", 2602).result, "落空");
assert.equal(b.escaped, 1);
assert.equal(b.fire("中", 2603).result, "落空"); // Still outside the screen.
assert.equal(b.fire("中", 2703).result, "命中");
assert.equal(b.kills, 1);
b.advance(10000);
assert.equal(b.escaped, 3);
assert.equal(b.fire("左", duration), undefined);
assert.equal(b.escaped, 23);
assert.equal(b.history.length, 8);
console.log("flight autonomous rules passed");

// Deterministic random sources for lane changes. Firing must not affect the plan.
const setup = () => {
  const nums = [0.01, 0.2, 0, 0.99, 0.6, 0.7, 0.5, 0];
  return new Battle(4500, () => nums.shift() ?? 0.1, true);
};
const free = setup(),
  active = setup();
assert.equal(active.fire("左", 899).result, "命中");
active.advance(900);
assert.equal(active.position.x, 90);
assert.equal(active.fire("右", 1280).result, "落空");
assert.equal(active.enemy, "中");
assert.equal(active.hp, 1);
assert.equal(active.position.x, 270);
const middle = setup();
assert.equal(middle.fire("中", 1280).result, "命中");
free.advance(1660);
active.advance(1660);
assert.deepEqual(active.changes, free.changes);
assert.equal(active.position.x, 450);
assert.equal(active.fire("右", 1660).result, "击落");
assert.equal(active.history.at(-1).from, "左");
assert.equal(active.history.at(-1).position.x, 450);
assert.equal(active.target, 2);
assert.equal(active.enemy, "中");
assert.equal(active.fire("中", 1661).result, "落空");
assert.equal(active.fire("中", 1900).result, "击落");
assert.equal(active.changes.length, 1);
free.advance(duration);
assert.equal(free.changes.length, 14);
assert.equal(free.escaped, 13);
assert.ok(free.changes.every((c, i) => c.target === i + 1 && c.from !== c.to));
assert.equal(b.changes.length, 0);
console.log(
  "Random lane transition, same-target HP, escape and no tool coupling OK",
);

// All speeds start outside the field. Flight geometry must be independent
// of the rendering frequency, including a frame that skips the whole turn.
for (const speed of [2500, 4500, 8500]) {
  const scenario = () => {
    const draws = [0.99, 0.6, 0.2, 0, 0.42, 0.2, 0.6, 0.4];
    return new Battle(speed, () => draws.shift() ?? 0.5, true);
  };
  const game = scenario();
  assert.ok(game.position.y < -32);
  assert.equal(game.fire("右", 0).result, "落空");
  const path = new Set();
  for (let ms = 1; ms < speed; ms++) {
    const previous = game.position;
    game.advance(ms);
    assert.ok(Math.abs(game.position.x - previous.x) < 1);
    assert.ok(game.position.y > previous.y && game.position.y < defense);
    path.add(game.enemy);
  }
  assert.deepEqual([...path], ["右", "中", "左"]);
  assert.ok(defense - game.position.y < 1);
  game.advance(speed);
  assert.equal(game.escaped, 1);
  assert.deepEqual(game.departing, { ms: speed, x: 90 });
  assert.ok(game.position.y < -32);
  game.advance(speed + exitTime - 1);
  assert.ok(game.departing);
  const skipped = scenario();
  skipped.advance(speed + exitTime - 1);
  assert.deepEqual(game.changes, skipped.changes);
  assert.deepEqual(game.position, skipped.position);
  assert.deepEqual(game.departing, skipped.departing);
  game.advance(speed + exitTime);
  assert.equal(game.departing, undefined);
}
console.log("Top entry, continuous movement, frame skips and fly-through OK");
