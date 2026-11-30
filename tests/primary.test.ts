import { describe, expect, it } from 'vitest';
import { levelProgram, MODE_AUTO, stepLevelCtl } from '../src/control/pzrControl';
import { BORIC_ACID_PPM, LOOP_FLOW_RATED, PZR_VOLUME, RCP_COASTDOWN_TAU } from '../src/sim/params';
import { initCvcs, makeupLabel, stepCvcs } from '../src/sim/primary/cvcs';
import { initPzr, pzrTrueEnergy, stepPzr } from '../src/sim/primary/pressurizer';
import { coreFlowFrac, loopFlows, steadyRcs, stepPumps, stepRcs } from '../src/sim/primary/rcs';
import { hL, satP } from '../src/sim/water/water';

describe('RCS loops', () => {
  it.each(['sg', 'rhr'] as const)('steady state (%s sink) is exactly steady', (sink) => {
    const st = steadyRcs({ coreHeat: sink === 'sg' ? 3000 : 6, sink, temp: sink === 'sg' ? 307 : 60, pumpsRunning: true });
    const t0 = [...st.rcs.t];
    for (let i = 0; i < 2000; i++) {
      stepRcs(st.rcs, { coreHeat: sink === 'sg' ? 3000 : 6, rhrFlow: st.rhrFlow, sgTsat: [st.sgTsat, st.sgTsat], sgUaFactor: [1, 1] }, 0.05);
    }
    st.rcs.t.forEach((t, i) => expect(t).toBeCloseTo(t0[i]!, 6));
  });

  it('flows: one pump gives 57.5 % core flow; coastdown halves speed in τ seconds', () => {
    expect(coreFlowFrac({ flow: loopFlows([1, 1], 3000) } as never)).toBeCloseTo(1, 6);
    const one = loopFlows([1, 0], 0);
    expect((one[0]! + one[1]!) / (2 * LOOP_FLOW_RATED)).toBeCloseTo(0.575, 6);
    const st = steadyRcs({ coreHeat: 3000, sink: 'sg', temp: 307, pumpsRunning: true }).rcs;
    st.pumpRunning[0] = false;
    for (let t = 0; t < RCP_COASTDOWN_TAU; t += 0.05) stepPumps(st, 0.05);
    expect(st.pumpSpeed[0]).toBeCloseTo(0.5, 2);
    expect(st.pumpSpeed[1]).toBe(1);
  });

  it('natural circulation carries decay heat with both pumps stopped', () => {
    const nc = loopFlows([0, 0], 60); // 2 % power
    expect(nc[0]! / LOOP_FLOW_RATED).toBeGreaterThan(0.03);
    expect(nc[0]! / LOOP_FLOW_RATED).toBeLessThan(0.06);
  });
});

describe('pressurizer', () => {
  const base = { surge: 0, hInsurge: 0, spray: 0, hSpray: 0, heaterMW: 0, porvMode: 0 };

  it('conserves mass and energy (including the stratified insurge layer)', () => {
    const s = initPzr(15.51, 50);
    const m0 = s.m;
    const u0 = pzrTrueEnergy(s);
    const hIn = hL(320);
    let loss = 0;
    for (let i = 0; i < 200; i++) {
      loss += 0.15 * ((s.t - 40) / 305) * 1000 * 0.05;
      stepPzr(s, { ...base, surge: 10, hInsurge: hIn, heaterMW: 0.3 }, 0.05);
    }
    for (let i = 0; i < 400; i++) {
      loss += 0.15 * ((s.t - 40) / 305) * 1000 * 0.05;
      stepPzr(s, { ...base, surge: -3, heaterMW: 0.3 }, 0.05);
    }
    expect(s.m - m0).toBeCloseTo(100 - 60, 6);
    // Energy in: insurge enthalpy + heaters − outsurge (saturated or layer water) − ambient loss.
    expect(s.layerMass).toBeGreaterThan(0);
    const expected = 100 * hIn + 0.3 * 1000 * 30 - loss;
    const out = u0 + expected - pzrTrueEnergy(s);
    // What left with the outsurge must lie between cool-layer and saturated enthalpy.
    expect(out / 60).toBeGreaterThan(hIn - 1);
    expect(out / 60).toBeLessThan(satP(15.51).hf + 1);
  });

  it('insurge and heaters raise pressure; spray and outsurge lower it', () => {
    const run = (f: Partial<typeof base>, seconds = 60) => {
      const s = initPzr(15.51, 50);
      for (let i = 0; i < seconds * 20; i++) stepPzr(s, { ...base, ...f }, 0.05);
      return s;
    };
    // About 0.07 MPa per % level, like a real pressurizer (insurge stratifies).
    const ins = run({ surge: 20, hInsurge: hL(323) });
    expect((ins.p - 15.51) / (ins.level - 50)).toBeGreaterThan(0.04);
    expect((ins.p - 15.51) / (ins.level - 50)).toBeLessThan(0.1);
    expect(run({ heaterMW: 1.8 }, 600).p).toBeGreaterThan(15.55);
    expect(run({ spray: 20, hSpray: hL(291) }).p).toBeLessThan(15.3);
    const out = run({ surge: -20 });
    expect(out.p).toBeLessThan(15.51);
    expect(out.level).toBeLessThan(50);
  });

  it('level follows liquid volume', () => {
    const s = initPzr(15.51, 40);
    const vf = satP(15.51).vf;
    for (let i = 0; i < 20 * 60; i++) stepPzr(s, { ...base, surge: 5, hInsurge: satP(15.51).hf }, 0.05);
    // 300 kg of saturated water ≈ 300·vf m³
    expect(s.level - 40).toBeCloseTo(((300 * vf) / PZR_VOLUME) * 100, 0);
  });
});

describe('CVCS boron control', () => {
  const noop = () => {};
  const base = { chargingDemand: 4.5, boronTarget: 1000, rcsBoron: 1000, rcsMass: 150_000, pzrLevel: 50 };

  it('holds when on target and feeds-and-bleeds toward a new target without overshoot', () => {
    const s = initCvcs();
    expect(stepCvcs(s, base, 0.05, noop)).toBe(0);
    expect(makeupLabel(s)).toBe('Holding');
    let b = 1000;
    for (let i = 0; i < 20 * 3600; i++) b += stepCvcs(s, { ...base, rcsBoron: b, boronTarget: 950 }, 0.05, noop);
    expect(b).toBeGreaterThanOrEqual(950);
    expect(b).toBeLessThan(950.1);
    expect(makeupLabel(s)).toBe('Holding');
  });

  it('dilutes at about 2–3 ppm/min and borates several times faster', () => {
    const s = initCvcs();
    const dil = -stepCvcs(s, { ...base, boronTarget: 0 }, 60, noop);
    const bor = stepCvcs(s, { ...base, boronTarget: 2500 }, 60, noop);
    expect(dil).toBeGreaterThan(2);
    expect(dil).toBeLessThan(4);
    expect(bor).toBeGreaterThan(4 * dil);
    expect(BORIC_ACID_PPM).toBe(7000);
  });

  it('isolates letdown on low pressurizer level', () => {
    const s = initCvcs();
    stepCvcs(s, { ...base, pzrLevel: 10 }, 0.05, noop);
    expect(s.letdown).toBe(0);
    stepCvcs(s, { ...base, pzrLevel: 30 }, 0.05, noop);
    expect(s.letdown).toBeGreaterThan(0);
  });

  it('level controller settles charging at letdown with zero error', () => {
    const ctl = { integral: 0 };
    let level = 40;
    let charging = 0;
    for (let i = 0; i < 20 * 3600; i++) {
      charging = stepLevelCtl(ctl, MODE_AUTO, level, 45, 4.5, 0, 0.05);
      level += (((charging - 4.5) / 594) / PZR_VOLUME) * 100 * 0.05;
    }
    expect(level).toBeCloseTo(45, 1);
    expect(charging).toBeCloseTo(4.5, 2);
    expect(levelProgram(291.7)).toBe(25);
    expect(levelProgram(307)).toBe(55);
  });
});

describe('pressure-dependent coolant (M12)', () => {
  it('loop water expands as pressure falls, so it surges into the pressurizer', () => {
    const st = steadyRcs({ coreHeat: 3000, sink: 'sg', temp: 300, pumpsRunning: true, pressure: 15.5 });
    const inputs = { coreHeat: 3000, rhrFlow: 0, sgTsat: [st.sgTsat, st.sgTsat], sgUaFactor: [1, 1] };
    const steady = stepRcs(st.rcs, { ...inputs, pressure: 15.5 }, 0.05);
    expect(Math.abs(steady)).toBeLessThan(1); // kg: steady at its own pressure
    const dm = stepRcs(st.rcs, { ...inputs, pressure: 10 }, 0.05);
    // About 1.5 % less dense at 10 MPa and 300 °C: about two tonnes leave the loops.
    expect(dm).toBeLessThan(-1000);
    expect(dm).toBeGreaterThan(-4000);
  });
});
