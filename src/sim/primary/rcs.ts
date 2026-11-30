/**
 * Reactor coolant system: two loops of well-mixed nodes
 *
 *   lower plenum → core → upper plenum ─┬→ hot leg 1 → SG 1 → cold leg 1 (RCP 1) ─┐
 *        ↑                              └→ hot leg 2 → SG 2 → cold leg 2 (RCP 2) ─┤
 *        └────────────────────────────────────────────────────────────────────────┘
 *
 * Each node solves C·dT/dt = W·(h_in − h(T)) + Q implicitly, which is stable at any
 * step and steady exactly when h = h_in + Q/W. RCS pressure effects on liquid
 * properties are neglected (properties are at 15.5 MPa).
 *
 * M2 STAND-IN: each steam generator secondary is a lumped saturated mass whose
 * steam is dumped above a pressure setpoint. M3 replaces it with the real secondary.
 */
import {
  LOOP_FLOW_RATED,
  N_LOOPS,
  NC_COEFF,
  RATED_THERMAL_MW,
  RCP_COASTDOWN_TAU,
  RCP_HEAT_MW,
  RCP_START_TAU,
  RCS_METAL_HEAT_CAPACITY,
  RHR_SINK_TEMP,
  RHR_UA,
  SG_UA,
  SINGLE_PUMP_FLOW_FACTOR,
  V_COLD_LEG,
  V_CORE,
  V_HOT_LEG,
  V_LOWER_PLENUM,
  V_SG_PRIMARY,
  V_UPPER_PLENUM,
} from '../params';
import { cpL, hL, rhoL, tFromHL } from '../water/water';

export const LP = 0;
export const CORE = 1;
export const UP = 2;
/** Per-loop node indices (loop i = 0, 1). */
export const HL = (i: number) => 3 + 3 * i;
export const SG = (i: number) => 4 + 3 * i;
export const CL = (i: number) => 5 + 3 * i;
export const NODE_NAMES = ['Lower plenum', 'Core', 'Upper plenum', 'Hot leg 1', 'SG 1', 'Cold leg 1', 'Hot leg 2', 'SG 2', 'Cold leg 2'];

export const NODE_VOLUMES = [
  V_LOWER_PLENUM,
  V_CORE,
  V_UPPER_PLENUM,
  V_HOT_LEG,
  V_SG_PRIMARY,
  V_COLD_LEG,
  V_HOT_LEG,
  V_SG_PRIMARY,
  V_COLD_LEG,
];
const TOTAL_VOLUME = NODE_VOLUMES.reduce((a, b) => a + b, 0);
const NODE_METAL = NODE_VOLUMES.map((v) => (RCS_METAL_HEAT_CAPACITY * v) / TOTAL_VOLUME);

export interface RcsState {
  /** Node temperatures, °C. */
  t: number[];
  /** RCP speed per loop, fraction of rated. */
  pumpSpeed: number[];
  /** Pump breaker closed (running) per loop. */
  pumpRunning: boolean[];
  /** Loop mass flow per loop, kg/s. */
  flow: number[];
  /** Heat transferred primary → secondary per SG last step, MW. */
  sgHeat: number[];
  /** Heat removed by RHR last step, MW. */
  rhrHeat: number;
  /** Total liquid mass in the loops (excluding the pressurizer), kg. */
  liquidMass: number;
}

export interface RcsInputs {
  /** Heat into the core coolant node, MW. */
  coreHeat: number;
  /** RHR flow fraction (0 when not in service). */
  rhrFlow: number;
  /** SG secondary saturation temperature per SG, °C. */
  sgTsat: readonly number[];
  /** Fraction of the tube bundle covered by water per SG (scales UA). */
  sgUaFactor: readonly number[];
  /** Injection into the lower plenum (safety injection), kg/s and kJ/kg. Its mass goes to the pressurizer balance. */
  injectionFlow?: number;
  injectionEnthalpy?: number;
  /** RCS pressure, MPa: water properties are taken at it (nominal-pressure tables if absent). */
  pressure?: number;
}

export const pumpHeat = (speed: number) => RCP_HEAT_MW * speed ** 3;

/**
 * Loop flows: pump-driven flow, or natural circulation driven by core heat when
 * that is larger (pumps stopped or coasting down).
 */
export function loopFlows(pumpSpeed: readonly number[], coreHeatMW: number, out: number[] = []): number[] {
  const nc = NC_COEFF * LOOP_FLOW_RATED * Math.cbrt(Math.max(0, coreHeatMW) / RATED_THERMAL_MW);
  for (let i = 0; i < N_LOOPS; i++) {
    const other = pumpSpeed[1 - i]!;
    const forced = pumpSpeed[i]! * LOOP_FLOW_RATED * (1 + (SINGLE_PUMP_FLOW_FACTOR - 1) * (1 - other));
    out[i] = Math.max(forced, nc);
  }
  return out;
}

export function liquidMass(t: readonly number[], p?: number): number {
  let m = 0;
  for (let i = 0; i < t.length; i++) m += rhoL(t[i]!, p) * NODE_VOLUMES[i]!;
  return m;
}

/** Heat capacity of a node including its metal, MJ/K. */
function nodeCapacity(i: number, t: number, p?: number): number {
  return (rhoL(t, p) * NODE_VOLUMES[i]! * cpL(t, p)) / 1000 + NODE_METAL[i]!;
}

/**
 * Remove energy (MJ) from the hot nodes (core exit and upper plenum), for
 * example when loop coolant flashes to steam that rises into the pressurizer.
 */
export function removeHotEnergy(s: RcsState, mj: number, p?: number): void {
  const cCore = nodeCapacity(CORE, s.t[CORE]!, p);
  const cUp = nodeCapacity(UP, s.t[UP]!, p);
  const dT = mj / (cCore + cUp);
  s.t[CORE] = s.t[CORE]! - dT;
  s.t[UP] = s.t[UP]! - dT;
}

/** Implicit node update. `hIn` kJ/kg, `w` kg/s, `q` MW. */
function updateNode(t: number[], i: number, hIn: number, w: number, q: number, dt: number, p?: number): void {
  const T = t[i]!;
  const c = nodeCapacity(i, T, p);
  const cp = cpL(T, p);
  t[i] = T + (dt * ((w * (hIn - hL(T, p))) / 1000 + q)) / (c + (dt * w * cp) / 1000);
}

/** SG primary outlet temperature from inlet temperature, flow and secondary saturation temperature. */
export function sgOutlet(tIn: number, w: number, tSec: number, uaFactor = 1, p?: number): number {
  if (w <= 1e-6) return tSec;
  const ntu = (SG_UA * uaFactor) / ((w * cpL(tIn, p)) / 1000);
  return tSec + (tIn - tSec) * Math.exp(-ntu);
}

export function stepPumps(s: RcsState, dt: number): void {
  for (let i = 0; i < N_LOOPS; i++) {
    const w = s.pumpSpeed[i]!;
    s.pumpSpeed[i] = s.pumpRunning[i]
      ? 1 + (w - 1) * Math.exp(-dt / RCP_START_TAU)
      : w / (1 + (w * dt) / RCP_COASTDOWN_TAU); // exact for dω/dt = −ω²/τ
    if (s.pumpSpeed[i]! < 1e-4) s.pumpSpeed[i] = 0;
  }
}

/** Advance loop temperatures. Returns the change in loop liquid mass over the step, kg. */
export function stepRcs(s: RcsState, inp: RcsInputs, dt: number): number {
  const t = s.t;
  const p = inp.pressure;
  const h = (T: number) => hL(T, p);
  loopFlows(s.pumpSpeed, inp.coreHeat, s.flow);
  const wCore = s.flow[0]! + s.flow[1]!;

  // Lower plenum: mixing of the cold legs; RHR heat exchanger takes suction here.
  s.rhrHeat = inp.rhrFlow > 0 ? inp.rhrFlow * RHR_UA * (t[LP]! - RHR_SINK_TEMP) : 0;
  const hMix = wCore > 0 ? (s.flow[0]! * h(t[CL(0)]!) + s.flow[1]! * h(t[CL(1)]!)) / wCore : h(t[LP]!);
  // Injected water displaces its own volume (to the pressurizer); here it only cools the plenum.
  const qInj = inp.injectionFlow ? (inp.injectionFlow * ((inp.injectionEnthalpy ?? 0) - h(t[LP]!))) / 1000 : 0;
  updateNode(t, LP, hMix, wCore, qInj - s.rhrHeat, dt, p);
  updateNode(t, CORE, h(t[LP]!), wCore, inp.coreHeat, dt, p);
  updateNode(t, UP, h(t[CORE]!), wCore, 0, dt, p);

  for (let i = 0; i < N_LOOPS; i++) {
    const w = s.flow[i]!;
    updateNode(t, HL(i), h(t[UP]!), w, 0, dt, p);
    // Steam generator: effectiveness-NTU heat exchange, then the outlet plenum/tube inventory mixes.
    const tIn = t[HL(i)]!;
    const tOut = sgOutlet(tIn, w, inp.sgTsat[i]!, inp.sgUaFactor[i]!, p);
    s.sgHeat[i] = (w * (h(tIn) - h(tOut))) / 1000;
    updateNode(t, SG(i), h(tOut), w, 0, dt, p);
    updateNode(t, CL(i), h(t[SG(i)]!), w, pumpHeat(s.pumpSpeed[i]!), dt, p);
  }

  // Liquid mass at this pressure: the loops swell as pressure falls as well as when they heat.
  const m = liquidMass(t, p);
  const dm = m - s.liquidMass;
  s.liquidMass = m;
  return dm;
}

// ---------------------------------------------------------------- Steady states

export interface RcsSteadySpec {
  /** Core heat into the coolant, MW. */
  coreHeat: number;
  /**
   * `sg`: SG steam dumps remove the heat and the loop Tavg (hot leg + cold leg)/2 = `temp`.
   * `rhr`: RHR removes the heat with the lower plenum at `temp`, and the SGs are idle.
   */
  sink: 'sg' | 'rhr';
  temp: number;
  pumpsRunning: boolean;
  /** RCS pressure, MPa (nominal-pressure tables if absent). */
  pressure?: number;
}

export interface RcsSteady {
  rcs: RcsState;
  /** SG secondary saturation temperature that holds this state, °C (both SGs). */
  sgTsat: number;
  /** Heat to each SG, MW. */
  sgHeat: number;
  /** RHR flow fraction that holds this state (0 for `sg`). */
  rhrFlow: number;
}

/** Build an exactly steady RCS state (both loops symmetric). */
export function steadyRcs(spec: RcsSteadySpec): RcsSteady {
  const p = spec.pressure;
  const hL_ = (T: number) => hL(T, p);
  const tFromHL_ = (hh: number) => tFromHL(hh, p);
  const speed = spec.pumpsRunning ? 1 : 0;
  const flow = loopFlows([speed, speed], spec.coreHeat);
  const w = flow[0]!;
  const qp = pumpHeat(speed);
  const dhCore = (spec.coreHeat * 1000) / (2 * w);
  const dhPump = (qp * 1000) / w;
  const t = new Array<number>(9).fill(spec.temp);
  let sgT: number;
  let sgHeat = 0;
  let rhrFlow = 0;

  if (spec.sink === 'sg') {
    // Find the cold leg temperature giving the requested loop Tavg.
    let lo = spec.temp - 60;
    let hi = spec.temp;
    let tc = spec.temp;
    let th = spec.temp;
    for (let k = 0; k < 80; k++) {
      tc = 0.5 * (lo + hi);
      th = tFromHL_(hL_(tc) + dhCore);
      if ((th + tc) / 2 > spec.temp) hi = tc;
      else lo = tc;
    }
    const tsgOut = tFromHL_(hL_(tc) - dhPump);
    const e = Math.exp(-SG_UA / ((w * cpL(th, p)) / 1000));
    sgT = (tsgOut - th * e) / (1 - e);
    sgHeat = (w * (hL_(th) - hL_(tsgOut))) / 1000;
    t[LP] = tc;
    t[CORE] = th;
    t[UP] = th;
    for (let i = 0; i < 2; i++) {
      t[HL(i)] = th;
      t[SG(i)] = tsgOut;
      t[CL(i)] = tc;
    }
  } else {
    const qRhr = spec.coreHeat + 2 * qp;
    const tLp = spec.temp;
    const tCore = tFromHL_(hL_(tLp) + dhCore);
    const tCl = tFromHL_(hL_(tLp) + (qRhr * 1000) / (2 * w));
    t[LP] = tLp;
    t[CORE] = tCore;
    t[UP] = tCore;
    for (let i = 0; i < 2; i++) {
      t[HL(i)] = tCore;
      t[SG(i)] = tCore;
      t[CL(i)] = tCl;
    }
    sgT = tCore; // idle SGs at loop temperature
    rhrFlow = qRhr / (RHR_UA * (tLp - RHR_SINK_TEMP));
  }

  const rcs: RcsState = {
    t,
    pumpSpeed: [speed, speed],
    pumpRunning: [spec.pumpsRunning, spec.pumpsRunning],
    flow,
    sgHeat: [sgHeat, sgHeat],
    rhrHeat: 0,
    liquidMass: liquidMass(t, p),
  };
  return { rcs, sgTsat: sgT, sgHeat, rhrFlow };
}

/** Loop average temperature (hot leg + cold leg)/2, averaged over both loops, °C. */
export function loopTavg(s: RcsState): number {
  return (s.t[HL(0)]! + s.t[CL(0)]! + s.t[HL(1)]! + s.t[CL(1)]!) / 4;
}

/** Core flow as a fraction of rated (both loops at rated flow = 1). */
export const coreFlowFrac = (s: RcsState) => (s.flow[0]! + s.flow[1]!) / (N_LOOPS * LOOP_FLOW_RATED);

/** Average moderator temperature in the core, °C. */
export const coreModTemp = (s: RcsState) => (s.t[LP]! + s.t[CORE]!) / 2;
