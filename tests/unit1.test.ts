import { describe, expect, it } from 'vitest';
import { SimEngine } from '../src/engine/engine';
import { INITIAL_CONDITIONS, type InitialCondition, type SimEvent } from '../src/engine/types';
import { computeReactivity } from '../src/sim/core/core';
import { makeRods } from '../src/sim/core/rods';
import { ECP_COUNTER } from '../src/sim/initialConditions';
import { OVERLAP_COUNTER_MAX, TAVG_HZP } from '../src/sim/params';
import { coreModTemp } from '../src/sim/primary/rcs';
import { createUnit1Model, type Unit1State } from '../src/sim/unit1';

const STEPS_PER_S = 20;

function plant(ic: InitialCondition) {
  const e = new SimEngine(createUnit1Model(), ic);
  const events: SimEvent[] = [];
  const messages = () => events.flatMap((ev) => (ev.kind === 'message' ? [ev.text] : []));
  const run = (seconds: number, until?: () => boolean) => {
    for (let i = 0; i < seconds * STEPS_PER_S; i++) {
      events.push(...e.stepOnce());
      if (until?.()) return true;
    }
    return false;
  };
  const tag = (id: string) => e.readTags()[id] as number;
  const flag = (id: string) => e.readTags()[id] as boolean;
  return { e, run, tag, flag, events, messages };
}

describe('initial conditions', () => {
  it.each(INITIAL_CONDITIONS)('%s is steady for 10 minutes', (ic) => {
    const p = plant(ic);
    const a = p.e.readTags();
    p.run(600);
    const b = p.e.readTags();
    const near = (id: string, tol: number) => expect(Math.abs((b[id] as number) - (a[id] as number))).toBeLessThan(tol);
    near('RCS.TAVG', 0.02);
    near('CORE.FUEL.TAVG', 0.1);
    near('PZR.PRESS', 0.005);
    near('PZR.LEVEL', 0.05);
    near('RCS.BORON.PPM', 0.01);
    const ratio = (b['NI.PR.PCT'] as number) / (a['NI.PR.PCT'] as number);
    expect(Math.abs(ratio - 1)).toBeLessThan(ic === 'hot-zero-power' ? 0.05 : 0.001);
    expect(p.messages()).toEqual([]);
  });

  it('power ICs produce rated power at programmed temperatures', () => {
    const p100 = plant('power-100');
    expect(p100.tag('CORE.POWER.THERMAL.MW')).toBeCloseTo(3000, 3);
    expect(p100.tag('RCS.TAVG')).toBeCloseTo(307, 3);
    expect(p100.tag('RCS.L1.DT')).toBeGreaterThan(30);
    expect(p100.tag('RCS.L1.DT')).toBeLessThan(35);
    expect(p100.tag('SG.1.PRESS')).toBeGreaterThan(6.5);
    expect(p100.tag('SG.1.PRESS')).toBeLessThan(7.0);
    expect(p100.tag('PZR.LEVEL')).toBeCloseTo(55, 3);
    expect(plant('power-50').tag('CORE.POWER.THERMAL.MW')).toBeCloseTo(1500, 3);
  });

  it('shutdown states have adequate margin; cold boron covers all rods out', () => {
    expect(plant('hot-standby').tag('RX.RHO.TOTAL')).toBeLessThan(-1300);
    expect(plant('cold-shutdown').tag('RX.RHO.TOTAL')).toBeLessThan(-5000);
    const cold = createUnit1Model().init('cold-shutdown') as Unit1State;
    const aro = computeReactivity(
      { ...cold.core, rods: makeRods(true, OVERLAP_COUNTER_MAX) },
      { boronPpm: cold.boron, modTemp: coreModTemp(cold.rcs), flowFrac: 1 },
    );
    expect(aro.total).toBeCloseTo(-1000, 3);
    const hot = createUnit1Model().init('hot-standby') as Unit1State;
    expect(cold.boron).toBeGreaterThan(hot.boron + 200);
  });

  it('hot standby boron puts the critical rod position at the ECP', () => {
    const hs = createUnit1Model().init('hot-standby') as Unit1State;
    const atEcp = computeReactivity(
      { ...hs.core, rods: makeRods(true, ECP_COUNTER) },
      { boronPpm: hs.boron, modTemp: TAVG_HZP, flowFrac: 1 },
    );
    expect(Math.abs(atEcp.total)).toBeLessThan(1);
  });

  it('has a realistic power defect from HZP to HFP', () => {
    const r = (ic: InitialCondition) => {
      const p = plant(ic);
      return p.tag('RX.RHO.DOPPLER') + p.tag('RX.RHO.MOD');
    };
    const defect = r('power-100') - r('hot-zero-power');
    expect(defect).toBeLessThan(-1000);
    expect(defect).toBeGreaterThan(-2500);
  });
});

describe('reactor operation', () => {
  it('approach to criticality: counts multiply, then supercritical just past the ECP', () => {
    const p = plant('hot-standby');
    const cps0 = p.tag('NI.SR.CPS');
    p.e.setInput('ROD.OUT', true);
    p.run(1800, () => p.tag('ROD.OVERLAP.COUNTER') >= ECP_COUNTER - 60);
    p.e.setInput('ROD.OUT', false);
    p.run(600);
    expect(p.tag('NI.SR.CPS') / cps0).toBeGreaterThan(5);
    expect(Math.abs(p.tag('NI.SUR.DPM'))).toBeLessThan(0.02);
    p.e.setInput('ROD.OUT', true);
    p.run(120, () => p.tag('ROD.OVERLAP.COUNTER') >= ECP_COUNTER + 10);
    p.e.setInput('ROD.OUT', false);
    p.run(120);
    expect(p.tag('RX.RHO.TOTAL')).toBeGreaterThan(0);
    expect(p.tag('NI.SUR.DPM')).toBeGreaterThan(0.2);
    expect(p.tag('NI.SUR.DPM')).toBeLessThan(1.5);
  });

  it('a dilution at power with rods in manual raises Tavg (the turbine holds the load)', () => {
    const p = plant('power-50');
    const b0 = p.tag('RCS.BORON.PPM');
    const t0 = p.tag('RCS.TAVG');
    const pr0 = p.tag('NI.PR.PCT');
    const mass = p.tag('RCS.MASS') * 1000;
    p.e.setInput('ROD.MODE', 0);
    p.e.setInput('CVCS.BORON.TARGET', b0 - 10);
    p.run(1800);
    expect(p.tag('RCS.BORON.PPM')).toBeCloseTo(b0 - 10, 1);
    expect(p.tag('RCS.TAVG')).toBeGreaterThan(t0 + 0.5);
    // Reactor power is set by the turbine's steam demand, so it barely moves.
    expect(Math.abs(p.tag('NI.PR.PCT') - pr0)).toBeLessThan(2);
    expect(mass).toBeGreaterThan(0);
  });

  it('a turbine load increase with rods in manual: reactor follows through moderator feedback', () => {
    const p = plant('power-50');
    p.e.setInput('ROD.MODE', 0);
    const mwe0 = p.tag('GEN.MWE');
    p.e.setInput('TURB.LOAD.SP', mwe0 + 80);
    p.run(900);
    expect(p.tag('GEN.MWE')).toBeCloseTo(mwe0 + 80, 0);
    expect(p.tag('NI.PR.PCT')).toBeGreaterThan(55);
    expect(p.tag('NI.PR.PCT')).toBeLessThan(62);
    // Without rod motion Tavg falls below the rising Tref.
    expect(p.tag('RCS.TAVG')).toBeLessThan(p.tag('RCS.TREF') - 1);
    expect(p.flag('RPS.TRIPPED')).toBe(false);
  });

  it('a runaway rod withdrawal from HZP trips on the power range low setpoint (below P-10)', () => {
    const p = plant('hot-zero-power');
    p.e.setInput('ROD.OUT', true);
    expect(p.run(900, () => p.flag('RPS.TRIPPED'))).toBe(true);
    expect(p.e.readTags()['RPS.TRIP_CAUSE']).toBe('Power range high flux (low setpoint)');
    expect(p.events.some((ev) => ev.kind === 'slowdown')).toBe(true);
    p.run(3);
    expect(p.tag('ROD.CD.POS')).toBe(0);
  });

  it('manual trip latches; reset refused while the signal persists', () => {
    const p = plant('power-50');
    p.e.setInput('RPS.MANUAL_TRIP', true);
    p.run(1);
    expect(p.flag('RPS.TRIPPED')).toBe(true);
    p.e.setInput('RPS.RESET', true);
    p.run(0.1);
    p.e.setInput('RPS.RESET', false);
    expect(p.flag('RPS.TRIPPED')).toBe(true);
    p.e.setInput('RPS.MANUAL_TRIP', false);
    p.run(30);
    p.e.setInput('RPS.RESET', true);
    p.run(0.1);
    expect(p.flag('RPS.TRIPPED')).toBe(false);
    p.e.setInput('ROD.MODE', 0);
    p.e.setInput('ROD.SELECT', 1); // shutdown banks
    p.e.setInput('ROD.OUT', true);
    p.run(10);
    expect(p.tag('ROD.SA.POS')).toBeGreaterThan(5);
  });

  it('after a trip the plant settles at no-load conditions and pressure control recovers', () => {
    const p = plant('power-100');
    p.e.setInput('RPS.MANUAL_TRIP', true);
    p.run(60);
    expect(p.e.readTags()['TURB.STATE']).not.toBe('On line'); // reactor trip trips the turbine
    // Post-trip shrink: pressure and level fall, but no low-pressure condition.
    expect(p.tag('PZR.PRESS')).toBeLessThan(15.0);
    expect(p.tag('PZR.PRESS')).toBeGreaterThan(13.4);
    p.run(1740);
    expect(Math.abs(p.tag('RCS.TAVG') - TAVG_HZP)).toBeLessThan(1);
    expect(Math.abs(p.tag('PZR.PRESS') - 15.51)).toBeLessThan(0.1);
    expect(Math.abs(p.tag('PZR.LEVEL') - p.tag('PZR.LEVEL.SP'))).toBeLessThan(3);
    expect(Math.abs(p.tag('SG.1.NR') - 50)).toBeLessThan(5);
    expect(p.tag('RX.RHO.XENON')).toBeLessThan(-2700); // xenon building after the trip
  });

  it('losing an RCP at power trips the reactor on low flow; the other loop keeps circulating', () => {
    const p = plant('power-100');
    p.e.setInput('RCP.1.RUN', false);
    expect(p.run(30, () => p.flag('RPS.TRIPPED'))).toBe(true);
    expect(p.e.readTags()['RPS.TRIP_CAUSE']).toBe('RCS flow low');
    p.run(600);
    expect(p.tag('RCP.1.SPEED')).toBeLessThan(5);
    expect(p.tag('RCS.FLOW.PCT')).toBeGreaterThan(55);
    expect(p.tag('CORE.SUBCOOLING')).toBeGreaterThan(20);
  });
});

describe('primary system operation', () => {
  it('pressure control: heaters raise pressure to a higher setpoint, spray lowers it', () => {
    const p = plant('power-100');
    p.e.setInput('PZR.PRESS.SP', 15.8);
    p.run(30);
    expect(p.tag('PZR.HEATERS.MW')).toBeGreaterThan(1.5); // backup heaters on
    p.run(1800);
    expect(Math.abs(p.tag('PZR.PRESS') - 15.8)).toBeLessThan(0.05);
    p.e.setInput('PZR.PRESS.SP', 15.3);
    p.run(30);
    expect(p.tag('PZR.SPRAY.FLOW')).toBeGreaterThan(5);
    p.run(1800);
    expect(Math.abs(p.tag('PZR.PRESS') - 15.3)).toBeLessThan(0.05);
  });

  it('manual heaters drive pressure up until the PORV lifts in auto', () => {
    const p = plant('hot-standby');
    p.e.setInput('PZR.PRESS.MODE', 0);
    p.e.setInput('PZR.HEATERS', 100);
    expect(p.run(4 * 3600, () => p.flag('PZR.PORV.OPEN'))).toBe(true);
    expect(p.tag('PZR.PRESS')).toBeGreaterThan(16.1);
    p.run(60);
    expect(p.tag('PZR.PRESS')).toBeLessThan(16.3);
    expect(p.tag('PZR.PRT.MASS')).toBeGreaterThan(0);
    expect(p.messages()).toContain('ALARM: PORV open');
  });

  it('conserves RCS mass: inventory change equals charging + SI − letdown − relief', () => {
    const p = plant('power-100');
    const m0 = p.tag('RCS.MASS') * 1000;
    let net = 0;
    p.e.setInput('RPS.MANUAL_TRIP', true);
    p.e.setInput('PZR.PORV', 2); // force a relief path too
    for (let i = 0; i < 600 * STEPS_PER_S; i++) {
      p.e.stepOnce();
      const t = p.e.readTags();
      const inflow = (t['CVCS.CHG.FLOW'] as number) + (t['ESF.SI.FLOW'] as number);
      net += (inflow - (t['CVCS.LD.FLOW'] as number) - (t['PZR.RELIEF.FLOW'] as number)) * 0.05;
    }
    const dm = p.tag('RCS.MASS') * 1000 - m0;
    expect(Math.abs(dm - net)).toBeLessThan(1); // kg
    expect(p.tag('PZR.PRT.MASS')).toBeGreaterThan(1000);
  });

  it('heatup from cold shutdown on pump heat at a realistic rate with pressure and level held', () => {
    const p = plant('cold-shutdown');
    const t0 = p.tag('RCS.TAVG');
    p.e.setInput('RHR.RUN', false);
    p.run(3600);
    const rate = p.tag('RCS.TAVG') - t0; // K per hour
    expect(rate).toBeGreaterThan(20);
    expect(rate).toBeLessThan(45);
    expect(Math.abs(p.tag('PZR.PRESS') - 2.8)).toBeLessThan(0.05);
    expect(Math.abs(p.tag('PZR.LEVEL') - 25)).toBeLessThan(3);
    expect(p.tag('CVCS.CHG.FLOW')).toBeLessThan(p.tag('CVCS.LD.FLOW')); // letting down the expansion
  });

  it('RCP start is blocked at low pressure; RHR cannot be placed in service hot', () => {
    const p = plant('cold-shutdown');
    p.e.setInput('RCP.1.RUN', false);
    p.e.setInput('PZR.PORV', 2);
    p.run(3600, () => p.tag('PZR.PRESS') < 2.1);
    p.e.setInput('PZR.PORV', 0);
    p.e.setInput('RCP.1.RUN', true);
    p.run(5);
    expect(p.flag('RCP.1.RUNNING')).toBe(false);
    expect(p.messages().some((m) => m.startsWith('RCP 1 start blocked'))).toBe(true);

    const h = plant('hot-standby');
    h.e.setInput('RHR.RUN', true);
    h.run(1);
    expect(h.flag('RHR.IN_SERVICE')).toBe(false);
    expect(h.messages().some((m) => m.startsWith('RHR cannot be placed in service'))).toBe(true);
  });
});

describe('manual rod speed', () => {
  it('moves the rods at the operator’s chosen speed', () => {
    const speedAt = (v: number) => {
      const p = plant('hot-standby');
      p.e.setInput('ROD.MODE', 0);
      p.e.setInput('ROD.MAN_SPEED', v);
      for (let i = 0; i < 10; i++) {
        p.e.setInput('ROD.OUT', true);
        p.e.stepOnce();
      }
      return p.tag('ROD.SPEED');
    };
    expect(speedAt(48)).toBe(48);
    expect(speedAt(16)).toBe(16);
    expect(speedAt(72)).toBe(72);
  });
});
