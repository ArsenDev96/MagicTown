// Phase 3.16.6: deterministic tests of the footstep timing (src/audio/footsteps.ts).
//
//   node tools/tests/footsteps.mjs
//
// No browser, no server, no audio: the timing is a pure function of the positions it is fed, so
// every assertion here is exact and repeatable. (Phase 3.11's "sprinting: faster and louder
// footsteps" check measured two one-second windows of a real run, which included the sprint's
// ramp-up and the browser's timing jitter, and failed now and then. The cadence is checked here
// instead, over long steady runs; tools/tests/audio.mjs checks that the page uses it.)
import { STEP_TUNING, StepTracker } from '../../src/audio/footsteps.ts';

let failed = 0;
const check = (name, ok, extra = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
};
const WALK = 4.2, SPRINT = 6.5; // PlayerController's walk and sprint speeds (m/s)

/** Runs a character along +x at `speed` for `seconds` at `fps`; returns the step times and events. */
function run(speed, seconds, fps, { grounded = () => true, tracker = new StepTracker(), x0 = 0, t0 = 0, jitter = 0 } = {}) {
  const steps = [];
  let x = x0, t = t0;
  const frames = Math.round(seconds * fps);
  for (let i = 0; i < frames; i++) {
    const dt = 1 / fps + (jitter ? (((i * 7919) % 13) / 13 - 0.5) * jitter / fps : 0);
    t += dt;
    x += speed * dt;
    const e = tracker.update(x, 0, grounded(t), dt);
    if (e) steps.push({ t, ...e });
  }
  return { steps, x, t, tracker };
}
const rate = (r, a, b) => r.steps.filter((s) => s.t >= a && s.t < b).length / (b - a);
const median = (l) => [...l].sort((p, q) => p - q)[Math.floor(l.length / 2)];
const intervals = (steps) => steps.slice(1).map((s, i) => s.t - steps[i].t);

console.log('--- cadence');
{
  const w = run(WALK, 10, 60);
  const s = run(SPRINT, 10, 60);
  const wr = rate(w, 2, 10), sr = rate(s, 2, 10);
  check('walking: a step about every 1.25 m, 3.4 a second', Math.abs(wr - WALK / STEP_TUNING.walkStride) < 0.2, `${wr.toFixed(2)}/s`);
  check('sprinting: a step about every 1.55 m, 4.2 a second', Math.abs(sr - SPRINT / STEP_TUNING.sprintStride) < 0.2, `${sr.toFixed(2)}/s`);
  check('sprinting is a clearly faster cadence than walking (≥ 1.15×)', sr > wr * 1.15, `${(sr / wr).toFixed(2)}×`);
  check('walking steps are flagged walk, sprinting steps sprint', w.steps.slice(3).every((e) => !e.sprint) && s.steps.slice(4).every((e) => e.sprint));
  const wi = intervals(w.steps.slice(2)), si = intervals(s.steps.slice(2));
  check('the walking rhythm is even (every interval within 15 % of the median)', wi.every((v) => Math.abs(v - median(wi)) < median(wi) * 0.15), `median ${median(wi).toFixed(3)} s`);
  check('the sprinting rhythm is even too', si.every((v) => Math.abs(v - median(si)) < median(si) * 0.15), `median ${median(si).toFixed(3)} s`);
  check('the feet alternate', w.steps.every((e, i) => i === 0 || e.foot !== w.steps[i - 1].foot));
  check('a full run weighs more than a light stick push', run(WALK, 3, 60).steps.at(-1).weight > run(1.8, 6, 60).steps.at(-1).weight);
  check('the first step comes soon after setting off (< 0.3 s)', w.steps[0].t < 0.3, `${w.steps[0].t.toFixed(3)} s`);
}

console.log('--- the same walk at every frame rate');
{
  const counts = {};
  for (const fps of [15, 24, 30, 60, 90, 144, 240]) counts[fps] = run(WALK, 20, fps).steps.length;
  const ref = counts[60];
  check('walking 20 s: the same number of steps at 15, 24, 30, 60, 90, 144 and 240 fps (±2)', Object.values(counts).every((n) => Math.abs(n - ref) <= 2), JSON.stringify(counts));
  const sprints = {};
  for (const fps of [15, 30, 60, 144]) sprints[fps] = run(SPRINT, 20, fps).steps.length;
  check('sprinting 20 s: the same at 15, 30, 60 and 144 fps (±2)', Object.values(sprints).every((n) => Math.abs(n - sprints[60]) <= 2), JSON.stringify(sprints));
  const j = run(WALK, 20, 60, { jitter: 0.8 }).steps.length;
  check('uneven frame times (±40 %) change nothing (±2)', Math.abs(j - ref) <= 2, `${j} vs ${ref}`);
}

console.log('--- stopping, air, walls');
{
  const tr = new StepTracker();
  const go = run(WALK, 3, 60, { tracker: tr });
  const stop = run(0, 3, 60, { tracker: tr, x0: go.x, t0: go.t });
  check('no steps once the player has stopped (after the first 0.2 s)', stop.steps.filter((s) => s.t > go.t + 0.2).length === 0, `${stop.steps.length} in 3 s`);
  check('standing still from the start: nothing', run(0, 5, 60).steps.length === 0);
  const air = run(WALK, 3, 60, { grounded: (t) => !(t > 1 && t < 2) });
  check('no steps while airborne (1 s of a 3 s run in the air)', air.steps.filter((s) => s.t > 1.0 && s.t < 2.0).length === 0);
  check('…and they resume after landing', air.steps.filter((s) => s.t >= 2.0).length >= 2, `${air.steps.filter((s) => s.t >= 2).length} after`);
  // Pushing against a wall: the controls say "forward" but the position never changes.
  const wall = new StepTracker();
  const before = run(WALK, 1, 60, { tracker: wall });
  let steps = 0;
  for (let i = 0; i < 300; i++) if (wall.update(before.x, 0, true, 1 / 60)) steps++;
  check('pushing against a wall (position unchanged) makes no steps', steps === 0, `${steps}`);
  // Sliding along a wall at a reduced speed still steps, at the lower speed.
  const slide = run(2.0, 10, 60);
  check('sliding along a wall at 2 m/s: steps at that pace (1.6 a second)', Math.abs(rate(slide, 2, 10) - 2.0 / STEP_TUNING.walkStride) < 0.25, `${rate(slide, 2, 10).toFixed(2)}/s`);
}

console.log('--- lag, tab switches and teleports never burst');
{
  const tr = new StepTracker();
  const a = run(WALK, 2, 60, { tracker: tr });
  // A 5 s pause (hidden tab): one frame with a huge dt, the character having moved 21 m or not at all.
  const e1 = tr.update(a.x + 21, 0, true, 5);
  const after = run(WALK, 0.5, 60, { tracker: tr, x0: a.x + 21, t0: a.t + 5 });
  check('a 5 s gap is no step and no catch-up burst', e1 === null && after.steps.length <= 3, `${after.steps.length} in the next 0.5 s`);
  // A 0.2 s hitch (below the restart limit): at most one step in that frame.
  const tr2 = new StepTracker();
  const b = run(WALK, 2, 60, { tracker: tr2 });
  let burst = 0;
  const hitch = tr2.update(b.x + WALK * 0.2, 0, true, 0.2);
  if (hitch) burst++;
  check('a 0.2 s hitch makes at most one step', burst <= 1);
  // A teleport / respawn: a jump of metres in one frame.
  const tr3 = new StepTracker();
  const c = run(WALK, 2, 60, { tracker: tr3 });
  const tp = tr3.update(c.x + 7, 0, true, 1 / 60);
  check('a 7 m jump in one frame (Teleport, respawn) is no step', tp === null);
  const d = run(WALK, 1, 60, { tracker: tr3, x0: c.x + 7, t0: c.t });
  check('walking on after a teleport is normal again', d.steps.length >= 2 && d.steps.length <= 4, `${d.steps.length} in 1 s`);
  // Very low frame rate: never more than one step per frame.
  const slow = run(SPRINT, 10, 4);
  check('at 4 fps: one step per frame at most, and still stepping (30–40 in 40 frames)', slow.steps.length <= 40 && slow.steps.length >= 30, `${slow.steps.length} in 40 frames`);
  check('reset forgets everything (a new character, a reconnect)', (() => { const t = new StepTracker(); run(WALK, 1, 60, { tracker: t }); t.reset(); return t.measuredSpeed === 0 && t.update(100, 0, true, 1 / 60) === null; })());
}

console.log(`\n${failed ? failed + ' FAILED' : 'all passed'}`);
process.exit(failed ? 1 : 0);
