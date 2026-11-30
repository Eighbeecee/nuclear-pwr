/**
 * Plant advisor: contextual hints outside the tutorials. Once a second the
 * rules below are checked against the plant's tag values; a hint is shown
 * when its condition has held for `delay` seconds (so brief transients stay
 * quiet) and disappears as soon as it clears. Hints are suppressed while a
 * tutorial runs, since the tutorial panel gives its own guidance.
 */
import type { TagValues } from '../../engine/types';
import { readPlant } from './read';
import type { Unit1State } from './state';

export interface Hint {
  id: string;
  /** 'info' for advice, 'warn' when something will trip or damage the plant soon. */
  severity: 'info' | 'warn';
  text: string;
  /** Screen that holds the relevant controls. */
  screen: string;
}

export interface AdvisorState {
  /** Seconds of simulated time the advisor has run. */
  t: number;
  clock: number;
  /** Sim time at which each rule's condition became true. */
  since: Record<string, number>;
  active: Hint[];
}

export const newAdvisor = (): AdvisorState => ({ t: 0, clock: 0, since: {}, active: [] });

interface Rule {
  id: string;
  severity: Hint['severity'];
  screen: string;
  /** Seconds the condition must hold before the hint shows. */
  delay: number;
  /** Returns the hint text when the condition holds, otherwise undefined/false. */
  check(t: TagValues, s: Unit1State): string | false | undefined;
}

const n = (t: TagValues, id: string) => Number(t[id]);
const b = (t: TagValues, id: string) => Boolean(t[id]);
const alarm = (t: TagValues, id: string) => n(t, `ALM.${id}`) > 0;
const fmt = (v: number, d = 1) => v.toFixed(d);

export const ADVISOR_RULES: Rule[] = [
  {
    id: 'sur',
    severity: 'warn',
    screen: 'reactor',
    delay: 3,
    check: (t) =>
      !b(t, 'RPS.TRIPPED') &&
      n(t, 'NI.SUR.DPM') > 1 &&
      `Startup rate is ${fmt(n(t, 'NI.SUR.DPM'))} DPM. Stop withdrawing rods and let power level off; a fast rise can trip the reactor before feedback catches it.`,
  },
  {
    id: 'subcool',
    severity: 'warn',
    screen: 'primary',
    delay: 10,
    check: (t) =>
      n(t, 'CORE.SUBCOOLING') < 20 &&
      `Core exit subcooling is only ${fmt(n(t, 'CORE.SUBCOOLING'), 0)} K. Raise pressurizer pressure (setpoint or heaters) or lower coolant temperature to keep the coolant from boiling.`,
  },
  {
    id: 'low-sp',
    severity: 'warn',
    screen: 'secondary',
    delay: 5,
    check: (t) =>
      !b(t, 'RPS.TRIPPED') &&
      n(t, 'NI.PR.PCT') > 20 &&
      !b(t, 'GEN.BREAKER') &&
      'Power is above 20 % with the generator off line. Synchronise the turbine before 25 %, or reduce power: the low-setpoint power range trip is armed.',
  },
  {
    id: 'tavg-manual',
    severity: 'info',
    screen: 'reactor',
    delay: 60,
    check: (t) =>
      !b(t, 'RPS.TRIPPED') &&
      b(t, 'GEN.BREAKER') &&
      t['ROD.MODE'] !== 'Auto' &&
      Math.abs(n(t, 'ROD.TAVG_ERROR')) > 2 &&
      `Tavg is ${fmt(Math.abs(n(t, 'ROD.TAVG_ERROR')))} K ${n(t, 'ROD.TAVG_ERROR') > 0 ? 'above' : 'below'} its programme with rods in manual. ${
        n(t, 'ROD.TAVG_ERROR') > 0 ? 'Insert' : 'Withdraw'
      } rods a few steps, or switch rod control to Auto.`,
  },
  {
    id: 'ril',
    severity: 'info',
    screen: 'reactor',
    delay: 20,
    check: (t) =>
      (alarm(t, 'RIL') &&
        'Control rods are below the insertion limit, which leaves too little shutdown margin. Raise the boron target a little to push the rods back out, or reduce load.') ||
      (!b(t, 'RPS.TRIPPED') &&
        t['ROD.MODE'] === 'Auto' &&
        n(t, 'NI.PR.PCT') > 10 &&
        n(t, 'ROD.OVERLAP.COUNTER') - n(t, 'ROD.INSERTION_LIMIT') < 25 &&
        'Auto rods are close to the insertion limit (often xenon building after a power reduction). Lower the boron target by 5–10 ppm to dilute and give them room.'),
  },
  {
    id: 'rods-out',
    severity: 'info',
    screen: 'reactor',
    delay: 60,
    check: (t) =>
      !b(t, 'RPS.TRIPPED') &&
      n(t, 'NI.PR.PCT') > 50 &&
      n(t, 'ROD.OVERLAP.COUNTER') > 595 &&
      Math.abs(n(t, 'ROD.TAVG_ERROR')) > 0.8 &&
      n(t, 'ROD.TAVG_ERROR') < 0 &&
      'The control rods are almost fully withdrawn and Tavg is falling below programme, usually from xenon. Dilute (lower the boron target) to hold power.',
  },
  {
    id: 'pzr-level',
    severity: 'info',
    screen: 'primary',
    delay: 60,
    check: (t) => {
      const err = n(t, 'PZR.LEVEL') - n(t, 'PZR.LEVEL.SP');
      if (Math.abs(err) < 10) return false;
      return err < 0
        ? `Pressurizer level is ${fmt(-err, 0)} % below programme. Charging is at ${fmt(n(t, 'CVCS.CHG.FLOW'))} kg/s; if it cannot keep up, look for a leak (containment sump, SG radiation).`
        : `Pressurizer level is ${fmt(err, 0)} % above programme. Letdown will bring it back slowly; avoid heating the coolant quickly.`;
    },
  },
  {
    id: 'pzr-press',
    severity: 'info',
    screen: 'primary',
    delay: 30,
    check: (t) =>
      (alarm(t, 'PZR_P_LOW') || alarm(t, 'PZR_P_HIGH')) &&
      !b(t, 'ESF.SI.ACTIVE') &&
      !b(t, 'RPS.TRIPPED') &&
      `Pressurizer pressure is ${fmt(n(t, 'PZR.PRESS'), 2)} MPa. Check that pressure control is in Auto with the setpoint near 15.51 MPa; heaters raise pressure and spray lowers it.`,
  },
  {
    id: 'sg-level',
    severity: 'warn',
    screen: 'secondary',
    delay: 20,
    check: (t) => {
      const low = [1, 2].filter((i) => n(t, `SG.${i}.NR`) < 25);
      if (!low.length) return false;
      return `Steam generator ${low.join(' and ')} level is low. Check feedwater: main feed pumps running${
        b(t, 'FW.ISOLATED') ? ' (feedwater is isolated: reset SI to restore it)' : ''
      }, or auxiliary feedwater in Auto. Reducing steam flow helps it recover.`;
    },
  },
  {
    id: 'dt-margin',
    severity: 'warn',
    screen: 'protection',
    delay: 10,
    check: (t) =>
      alarm(t, 'DT_MARGIN') &&
      !b(t, 'RPS.TRIPPED') &&
      'The ΔT trip margin is small. Reduce load or lower Tavg, and check pressurizer pressure: low pressure shrinks the overtemperature margin.',
  },
  {
    id: 'afd',
    severity: 'info',
    screen: 'reactor',
    delay: 60,
    check: (t) => {
      if (!alarm(t, 'AFD') || b(t, 'RPS.TRIPPED')) return false;
      const dev = n(t, 'NI.AFD') - n(t, 'NI.AFD.TARGET');
      return dev < 0
        ? `ΔI is ${fmt(-dev)} % below its target: power has moved down the core. Withdraw control bank D a few steps (and borate to hold Tavg), and expect xenon to swing it back over the next hours.`
        : `ΔI is ${fmt(dev)} % above its target: power has moved up the core. Insert control bank D a few steps (and dilute to hold Tavg), and expect xenon to swing it back over the next hours.`;
    },
  },
  {
    id: 'cst',
    severity: 'info',
    screen: 'secondary',
    delay: 30,
    check: (t) =>
      alarm(t, 'CST_LOW') &&
      'The condensate storage tank is running low on auxiliary feedwater. Restore main feedwater (feed pumps on) before it empties.',
  },
  {
    id: 'grid',
    severity: 'info',
    screen: 'grid',
    delay: 90,
    check: (t, s) =>
      s.grid?.status === 'running' &&
      !b(t, 'RPS.TRIPPED') &&
      b(t, 'GEN.BREAKER') &&
      Math.abs(n(t, 'GRID.DEVIATION')) > 40 &&
      `Output is ${fmt(Math.abs(n(t, 'GRID.DEVIATION')), 0)} MWe ${n(t, 'GRID.DEVIATION') > 0 ? 'above' : 'below'} the dispatch target. Adjust the load setpoint, or turn on automatic dispatch on the Grid screen.`,
  },
  {
    id: 'si',
    severity: 'info',
    screen: 'protection',
    delay: 120,
    check: (t) =>
      b(t, 'ESF.SI.ACTIVE') &&
      n(t, 'CORE.SUBCOOLING') > 20 &&
      n(t, 'PZR.LEVEL') > 15 &&
      'Safety injection is still running although subcooling and pressurizer level have recovered. Once the cause is understood, reset SI on the Protection screen to restore normal charging and feedwater.',
  },
  {
    id: 'trip',
    severity: 'info',
    screen: 'protection',
    delay: 60,
    check: (t) =>
      b(t, 'RPS.TRIPPED') &&
      t['RPS.ACTIVE'] === '—' &&
      `The reactor is tripped (${String(t['RPS.TRIP_CAUSE'])}) and no trip signal remains. Stabilise the plant (steam dumps hold Tavg, AFW holds SG levels), then reset the trip on the Protection screen to start up again.`,
  },
];

const scratch: TagValues = {};

/** Re-evaluate the hints once a second of simulated time. */
export function stepAdvisor(s: Unit1State, dt: number): void {
  const a = s.advisor;
  a.t += dt;
  a.clock += dt;
  if (a.clock < 1 - 1e-9) return;
  a.clock = 0;
  if (s.tutorial?.status === 'running') {
    a.since = {};
    a.active = [];
    return;
  }
  readPlant(s, scratch);
  const active: Hint[] = [];
  for (const r of ADVISOR_RULES) {
    const text = r.check(scratch, s);
    if (!text) {
      delete a.since[r.id];
      continue;
    }
    a.since[r.id] ??= a.t;
    if (a.t - a.since[r.id]! >= r.delay) active.push({ id: r.id, severity: r.severity, text, screen: r.screen });
  }
  a.active = active;
}
