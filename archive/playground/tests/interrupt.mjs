import assert from "node:assert/strict";
import { InterruptGate } from "../app/interrupt.ts";

const gate = new InterruptGate();
let now = 0,
  cuts = 0;
const feed = (sequence) => {
  for (const value of sequence)
    gate.sample(value === "1", (now += 40), () => {
      cuts++;
      return true;
    });
};
gate.allow(4, now);
feed("11111100000011000000");
assert.equal(
  cuts,
  0,
  "do not cut on background level at startup or a short click",
);
feed("11011");
assert.equal(cuts, 1);
assert.equal(
  gate.allow(4, now),
  false,
  "drop delayed audio for the interrupted unit",
);
gate.end(4, "slot_eos");
assert.equal(
  gate.allow(5, now + 300),
  false,
  "a unit boundary is not a new reply",
);
gate.end(6, "turn_eos");
assert.equal(gate.allow(6, now + 500), false, "TTS can arrive after turn_eos");
assert.equal(gate.allow(7, now + 1000), true, "play the new reply");
gate.end(7, "turn_eos");
feed("0000001111");
assert.equal(cuts, 2);
assert.equal(gate.allow(7, now), false);
assert.equal(
  gate.allow(8, now + 100),
  true,
  "allow next turn when cutting a buffered tail",
);
feed("0000001111");
assert.equal(gate.allow(9, now + 400), false);
assert.equal(
  gate.allow(10, now + 3500),
  true,
  "recover if no end marker arrives",
);
assert.equal(gate.allow(9, now + 3600), false);
console.log("Interruption and late TTS checks OK");
