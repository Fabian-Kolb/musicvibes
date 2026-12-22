// Automatic render resolution: only lowered when the picture is what is slow.
import assert from 'node:assert/strict';
import { nextScale, AUTO_MAX } from '../src/render/quality.js';
import { glassShape } from '../src/render/glassSurfaces.js';

const budget = 1 / 60, min = 0.35;
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

near(nextScale(0.6, { frame: 0.033, budget, gpu: 0.014, min }), 0.55); // picture slow
near(nextScale(0.6, { frame: 0.033, budget, gpu: 0.002, min }), 0.6); // interface slow
near(nextScale(0.6, { frame: 0.033, budget, min }), 0.55); // no GPU timer: old behaviour
near(nextScale(0.6, { frame: budget, budget, gpu: 0.002, min }), 0.65); // room to go up
near(nextScale(0.6, { frame: budget, budget, gpu: 0.008, min }), 0.6); // next step would not fit
near(nextScale(AUTO_MAX, { frame: budget, budget, gpu: 0.001, min }), AUTO_MAX);
near(nextScale(0.36, { frame: 0.05, budget, gpu: 0.03, min }), min);
near(nextScale(0.35, { frame: budget, budget, gpu: 0.001, min: 0.5 }), 0.5); // style with a higher minimum
// It must settle: no picture cost may make it go up and down again and again.
for (let cost = 0.002; cost < 0.06; cost += 0.001) {
  let s = 0.6;
  const seen = [];
  for (let i = 0; i < 60; i++) {
    const gpu = cost * s * s;
    s = nextScale(s, { frame: Math.max(budget, gpu * 1.1), budget, gpu, min });
    if (i >= 40) seen.push(s.toFixed(3));
  }
  assert.equal(new Set(seen).size, 1, `unstable at ${cost}`);
}

const pill = glassShape(888, 48, { radius: 'pill', dense: false });
assert.deepEqual([pill.r, pill.bezel, pill.strength], [24, 13, 28]);
const panel = glassShape(382, 1056, { radius: 28, dense: true });
assert.deepEqual([panel.r, panel.bezel, panel.strength, panel.mag], [28, 24, 36, 0.03]);

console.log('all quality tests passed');
