import { describe, expect, it } from 'vitest';
import { SimEngine } from '../src/engine/engine';
import { INITIAL_CONDITIONS, type InitialCondition } from '../src/engine/types';
import { createUnit1Model } from '../src/sim/unit1';
import { ADVISOR_RULES, stepAdvisor, type Hint } from '../src/sim/unit1/advisor';
import { SCREENS } from '../src/ui/layout/screens';

function plant(ic: InitialCondition) {
  const e = new SimEngine(createUnit1Model(), ic);
  const run = (seconds: number) => {
    for (let i = 0; i < seconds * 20; i++) e.stepOnce();
  };
  const hints = () => JSON.parse(String(e.readTags()['ADVISOR.HINTS'])) as Hint[];
  const ids = () => hints().map((h) => h.id);
  return { e, run, hints, ids };
}

describe('advisor', () => {
  it('points every hint at a real screen, with unique ids', () => {
    const ids = new Set(SCREENS.map((sc) => sc.id));
    for (const r of ADVISOR_RULES) expect(ids.has(r.screen), r.id).toBe(true);
    expect(new Set(ADVISOR_RULES.map((r) => r.id)).size).toBe(ADVISOR_RULES.length);
  });

  it.each(INITIAL_CONDITIONS)('is quiet at a steady %s', (ic) => {
    const p = plant(ic);
    p.run(150);
    expect(p.hints()).toEqual([]);
  });

  it('suggests moving rods when Tavg drifts with rods in manual', () => {
    const p = plant('power-100');
    p.e.setInput('ROD.MODE', 0);
    p.e.setInput('TURB.LOAD.SP', 850); // less steam: Tavg rises above programme
    p.run(240);
    const h = p.hints().find((x) => x.id === 'tavg-manual');
    expect(h?.text).toMatch(/above its programme/);
    expect(h?.screen).toBe('reactor');
    // Back to auto: the hint clears once Tavg is restored.
    p.e.setInput('ROD.MODE', 1);
    p.run(240);
    expect(p.ids()).not.toContain('tavg-manual');
  });

  it('explains how to recover after a trip, but only once things settle', () => {
    const p = plant('power-100');
    p.e.setInput('RPS.MANUAL_TRIP', true);
    p.run(1);
    p.e.setInput('RPS.MANUAL_TRIP', false);
    p.run(20);
    expect(p.ids()).not.toContain('trip');
    p.run(60);
    expect(p.ids()).toContain('trip');
  });

  it('stays silent while a tutorial is running', () => {
    const p = plant('power-100');
    p.e.command('tutorial.start', { id: 'tut-shutdown' });
    p.e.setInput('RPS.MANUAL_TRIP', true);
    p.run(1);
    p.e.setInput('RPS.MANUAL_TRIP', false);
    p.run(90);
    expect(p.hints()).toEqual([]);
  });

  it('loads saves made before the advisor existed', () => {
    const p = plant('power-50');
    const snap = p.e.snapshot();
    delete (snap.state as unknown as Record<string, unknown>).advisor;
    p.e.restore(JSON.parse(JSON.stringify(snap)));
    p.run(5);
    expect(p.hints()).toEqual([]);
  });

  it('checks once per simulated second even when steps do not sum exactly to 1 s', () => {
    const e = new SimEngine(createUnit1Model(), 'power-100');
    const st = e.state as Parameters<typeof stepAdvisor>[0];
    st.advisor.clock = 0;
    // Ten steps of 0.1 s sum to 0.9999999999999999 in floating point.
    for (let i = 0; i < 10; i++) stepAdvisor(st, 0.1);
    expect(st.advisor.clock).toBe(0);
    for (let i = 0; i < 9; i++) stepAdvisor(st, 0.1);
    expect(st.advisor.clock).toBeGreaterThan(0.85);
  });
});
