import { describe, expect, it } from 'vitest';
import { otdtSetpoint } from '../src/control/rps';
import { SimEngine } from '../src/engine/engine';
import { axialOffset, axialPeak, stepAxial, type AxialInputs } from '../src/sim/core/axial';
import { AFD_TARGET, AXIAL_NODES, RCS_P_NOMINAL, TAVG_HFP } from '../src/sim/params';
import { CORE, coreModTemp, LP } from '../src/sim/primary/rcs';
import { createUnit1Model, type Unit1State } from '../src/sim/unit1';

function plant(ic: 'power-100' | 'hot-zero-power' = 'power-100') {
  const e = new SimEngine(createUnit1Model(), ic);
  const tag = (id: string) => Number(e.readTags()[id]);
  const run = (seconds: number, held: Record<string, boolean> = {}) => {
    for (let i = 0; i < seconds * 20; i++) {
      for (const [k, v] of Object.entries(held)) e.setInput(k, v);
      e.stepOnce();
    }
    for (const k of Object.keys(held)) e.setInput(k, false);
  };
  return { e, tag, run, s: () => e.state as Unit1State };
}

describe('axial power shape (M11)', () => {
  it('has a plausible full-power shape: bottom-skewed by the moderator heat-up, ΔI on target, no alarm', () => {
    const p = plant();
    p.run(60);
    expect(p.tag('NI.AO')).toBeGreaterThan(-15);
    expect(p.tag('NI.AO')).toBeLessThan(-5);
    expect(p.tag('CORE.FZ')).toBeGreaterThan(1.25);
    expect(p.tag('CORE.FZ')).toBeLessThan(1.5);
    expect(Math.abs(p.tag('NI.AFD') - p.tag('NI.AFD.TARGET'))).toBeLessThan(2);
    expect(p.tag('ALM.AFD')).toBe(0);
    expect(JSON.parse(String(p.e.readTags()['CORE.AXIAL']))).toHaveLength(AXIAL_NODES);
  });

  it('inserting control bank D pushes power down the core', () => {
    const p = plant();
    p.e.setInput('ROD.MODE', 0);
    const before = p.tag('NI.AFD');
    p.run(60, { 'ROD.IN': true }); // 48 steps
    p.run(30);
    expect(p.tag('NI.AFD')).toBeLessThan(before - 2);
  });

  it('xenon left out of balance oscillates axially over about a day', () => {
    const s = plant().s();
    const ax = structuredClone(s.axial);
    const inp: AxialInputs = { rodPos: s.core.rods.pos, boronPpm: s.boron, tIn: s.rcs.t[LP]!, tOut: s.rcs.t[CORE]!, fuelAvg: s.core.fuel.fuel, modAvg: coreModTemp(s.rcs) };
    // More xenon in the lower half than equilibrium, less in the upper half.
    ax.poisons.forEach((p, k) => {
      const f = k < AXIAL_NODES / 2 ? 1.15 : 0.85;
      p.xenon *= f;
    });
    const ao: number[] = [];
    for (let hr = 0; hr < 48; hr++) {
      for (let k = 0; k < 60; k++) stepAxial(ax, inp, 1, 60);
      ao.push(axialOffset(ax));
    }
    const base = axialOffset(s.axial);
    // Power moves at once to the less-poisoned top, then xenon follows it there and pushes it back
    // down past the start; the swing then returns, smaller: a damped oscillation of about a day.
    expect(ao[0]!).toBeGreaterThan(base + 10);
    const low = Math.min(...ao.slice(0, 24));
    const iLow = ao.indexOf(low);
    expect(low).toBeLessThan(base - 5);
    expect(iLow).toBeGreaterThan(8);
    expect(iLow).toBeLessThan(20);
    const high = Math.max(...ao.slice(iLow));
    expect(high).toBeGreaterThan(low + 8);
    expect(high).toBeLessThan(ao[0]!);
    expect(axialPeak(ax)).toBeLessThan(2.5);
  });

  it('reduces the overtemperature ΔT setpoint when ΔI strays far from its target', () => {
    const base = otdtSetpoint(TAVG_HFP, RCS_P_NOMINAL, AFD_TARGET);
    expect(otdtSetpoint(TAVG_HFP, RCS_P_NOMINAL, AFD_TARGET + 10)).toBe(base);
    expect(otdtSetpoint(TAVG_HFP, RCS_P_NOMINAL, AFD_TARGET - 20)).toBeCloseTo(base - 16, 6);
  });

  it('fills the axial state from a fresh start for saves made before it existed', () => {
    const p = plant();
    const saved = JSON.parse(JSON.stringify(p.e.snapshot()));
    delete saved.state.axial;
    const q = plant();
    q.e.restore(saved);
    q.run(1);
    expect(Number.isFinite(q.tag('NI.AFD'))).toBe(true);
  });
});
