// The wheel's landing math (src/wheel.js): every slice, both sides of the line, the snap to centre, the stage fit.
// Ported with the engine; the checks are unchanged, run for the original twelve slices and for the XP wheel's count.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe, it} from 'node:test';
import {contract} from '../../../contracts/validate.mjs';

const W = new Function(`return ${readFileSync(new URL('../src/wheel.js', import.meta.url), 'utf8')}`)()({document: {}});
const {BAND, MIN_TURNS, WHEEL_ZOOM, landingFor, rotationAt, snapAt, wheelFit, geometry, fanfareNotes, finishWin} = W;
const EPS = 1e-9;
const SIDES = ['crossed', 'shy'];
const XP_SLICES = contract['x-yeet-spin'].bonus_xp.length;

function checkPlan(g, plan, label) {
  const {SLICE_DEG, sliceAt, pointerAngle, lineOffset} = g;
  const s = plan.slice;
  // Before the snap: inside the drawn slice, within the band of one of its lines.
  assert.equal(sliceAt(plan.Rstop), s, `${label}: pre-snap slice`);
  const a = pointerAngle(plan.Rstop);
  const toLow = a - s * SLICE_DEG;
  const toHigh = (s + 1) * SLICE_DEG - a;
  const distance = Math.min(toLow, toHigh);
  assert.ok(distance >= BAND.min - EPS && distance <= BAND.max + EPS, `${label}: band ${distance}`);
  assert.ok(Math.abs(Math.abs(lineOffset(plan.Rstop)) - distance) < 1e-6, `${label}: line offset agrees`);
  // The pointer runs from a slice's high edge to its low edge: crossed has just come in over the high line, shy stops short of the low one.
  if (plan.side === 'crossed') assert.ok(toHigh < toLow, `${label}: crossed near the far line`);
  else assert.ok(toLow < toHigh, `${label}: shy near the near line`);
  // At rest: dead centre of the same slice, which shows the drawn value.
  assert.equal(sliceAt(plan.Rrest), s, `${label}: rest slice`);
  assert.ok(Math.abs(pointerAngle(plan.Rrest) - (s * SLICE_DEG + SLICE_DEG / 2)) < 1e-6, `${label}: rest centred`);
  // The spin curve: exact ends, never backwards, never past the stop.
  let previous = rotationAt(plan, 0);
  assert.ok(Math.abs(previous - plan.R0) < EPS, `${label}: starts at R0`);
  for (let i = 1; i <= 2000; i += 1) {
    const r = rotationAt(plan, (plan.duration * i) / 2000);
    assert.ok(r >= previous - EPS && r <= plan.Rstop + EPS, `${label}: monotonic`);
    previous = r;
  }
  assert.ok(Math.abs(rotationAt(plan, plan.duration) - plan.Rstop) < EPS, `${label}: ends at the stop`);
  // The snap never leaves the slice, overshoot included.
  for (let i = 0; i <= 400; i += 1) assert.equal(sliceAt(snapAt(plan, i / 400)), s, `${label}: snap stays in slice`);
  assert.ok(plan.theta >= MIN_TURNS * 360, `${label}: at least four whole turns`);
}

for (const count of [12, XP_SLICES]) {
  const g = geometry(count);
  describe(`wheel landing, ${count} slices`, () => {
    it('rests centred on every slice', () => {
      assert.ok(Math.abs(g.SLICE_DEG - 360 / count) < EPS);
      for (let s = 0; s < count; s += 1) {
        assert.equal(g.sliceAt(g.restRotation(s)), s);
        assert.ok(Math.abs(g.pointerAngle(g.restRotation(s)) - (s * g.SLICE_DEG + g.SLICE_DEG / 2)) < EPS);
        assert.ok(Math.abs(g.lineOffset(g.restRotation(s))) > g.SLICE_DEG / 2 - 0.001);
      }
    });

    it('every slice, both sides of the line, band edges and middle, many starts and launch speeds', () => {
      let checks = 0;
      const distances = [BAND.min, (BAND.min + BAND.max) / 2, BAND.max];
      for (let s = 0; s < count; s += 1) for (const side of SIDES) for (const distance of distances) {
        for (let R0 = -720; R0 <= 720; R0 += 7.3) for (const v0 of [700, 1080, 1500]) {
          const plan = g.planSpin({R0, slice: s, side, distance, v0, targetDuration: 10.5 + (v0 - 1080) / 800});
          checkPlan(g, plan, `slice ${s} ${side} d=${distance} R0=${R0} v0=${v0}`);
          assert.ok(plan.duration > 8 && plan.duration < 14, `duration ${plan.duration}`);
          checks += 1;
        }
      }
      assert.ok(checks >= count * 2 * 3 * 197 * 3, `${checks} plans`);
    });

    it('chained draws as the screen makes them: each spin starts where the last rested', () => {
      let R = g.restRotation(0);
      const sides = {crossed: 0, shy: 0};
      for (let i = 0; i < 5000; i += 1) {
        const slice = Math.floor(Math.random() * count);
        const plan = g.planSpin({R0: R - 16, slice, ...landingFor(Math.random), v0: 1080, targetDuration: 10.5});
        checkPlan(g, plan, `chained #${i}`);
        sides[plan.side] += 1;
        R = plan.Rrest;
      }
      assert.ok(sides.crossed > 2000 && sides.shy > 2000, JSON.stringify(sides));
    });

    it('the last line goes by well before the stop, so the end crawls', () => {
      const lastLine = (side, distance) => {
        const plan = g.planSpin({R0: 0, slice: 0, side, distance, v0: 1080, targetDuration: 10.5});
        for (let t = plan.duration; t > 0; t -= 0.001) if (g.sliceAt(rotationAt(plan, t)) !== 0) return plan.duration - t;
        return 0;
      };
      for (const distance of [BAND.min, BAND.max]) {
        assert.ok(lastLine('crossed', distance) > 0.6, `crossed ${distance}`);
        assert.ok(lastLine('shy', distance) > 2, `shy ${distance}`);
      }
      // The original's example: crossed at 1.5 degrees on twelve slices, the line went by 0.93 s before the stop.
      if (count === 12) assert.ok(Math.abs(lastLine('crossed', 1.5) - 0.93) < 0.01);
    });
  });
}

describe('wheel stage', () => {
  // The wheel box from wheelFit, zoomed about (50%, 7%) as the CSS does, with the 4% halo around it.
  const zoomedBox = (fit, zoom) => {
    const S = fit.size;
    const ox = fit.left + S / 2;
    const oy = fit.top + 0.07 * S;
    const at = (x, y) => [ox + (x - ox) * zoom, oy + (y - oy) * zoom];
    const [left, top] = at(fit.left - 0.04 * S, fit.top - 0.04 * S);
    const [right, bottom] = at(fit.left + 1.04 * S, fit.top + 1.04 * S);
    return {left, top, right, bottom};
  };

  it('the zoomed wheel never leaves its stage, at card widths and many others', () => {
    for (const [w, h] of [[336, 336], [292, 292], [700, 772], [584, 720], [1000, 500], [300, 900], [612, 772], [480, 480]]) {
      const fit = wheelFit(w, h);
      assert.ok(fit.size > 0);
      for (const zoom of [1, WHEEL_ZOOM]) {
        const box = zoomedBox(fit, zoom);
        assert.ok(box.left >= -0.5 && box.top >= -0.5 && box.right <= w + 0.5 && box.bottom <= h + 0.5, `${w}x${h} zoom ${zoom}: ${JSON.stringify(box)}`);
      }
      // And it uses the room: one side of the zoomed box touches the stage.
      const box = zoomedBox(fit, WHEEL_ZOOM);
      assert.ok(Math.min(box.left, box.top, w - box.right, h - box.bottom) < 2, `${w}x${h} leaves room unused`);
    }
  });
});

describe('wheel win', () => {
  it('the fanfare grows with the tier: three notes up to eight', () => {
    assert.equal(fanfareNotes(0).length, 3);
    assert.equal(fanfareNotes(5).length, 8);
    assert.equal(fanfareNotes(99).length, 8);
    assert.equal(fanfareNotes(Number.NaN).length, 3);
  });

  it('a throwing sound or confetti still reports the stop', () => {
    let stopped = 0;
    finishWin(3, {win() { throw Error('audio'); }, celebrate() { throw Error('canvas'); }, onStopped() { stopped += 1; }});
    assert.equal(stopped, 1);
  });

  it('rejects a slice count it cannot draw', () => {
    assert.throws(() => geometry(1));
    assert.throws(() => geometry(2.5));
  });
});
