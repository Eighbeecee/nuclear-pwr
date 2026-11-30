/**
 * Grid demand mode: the grid dispatches a generator target in 15-minute blocks
 * and pays the current price for every MWh. Imbalance, trips, safety-limit
 * violations and boron processing cost money. A difficulty multiplier rewards
 * running more of the plant by hand and coping with random equipment faults.
 *
 * Everything is deterministic from the session seed and saved with the game.
 */
import type { InputValues, StepContext } from '../../engine/types';
import { fuelCentreline } from '../core/core';
import { axialPeak } from '../core/axial';
import { powerRangePct } from '../core/instruments';
import { CORE } from '../primary/rcs';
import { tsat } from '../water/water';
import { FAULTS, type FaultId } from './faults';
import type { Unit1State } from './state';

// ---------------------------------------------------------------- Profiles

export interface GridProfile {
  id: string;
  title: string;
  summary: string;
  /** Session length, s. */
  duration: number;
  /** Random dispatch noise per block, MWe (± this). */
  noise: number;
  /** Hourly target (fraction of 1000 MWe) and price ($/MWh) points for one day. */
  day: [hour: number, load: number, price: number][];
  /** Per-day load and price scaling (index = day number from 0). */
  dayScale?: { load: number; price: number }[];
}

const TYPICAL_DAY: GridProfile['day'] = [
  [0, 0.98, 45],
  [1, 0.86, 40],
  [3, 0.66, 30],
  [5, 0.65, 32],
  [7, 0.85, 60],
  [9, 0.95, 80],
  [12, 0.92, 72],
  [14, 0.88, 68],
  [17, 0.97, 95],
  [19, 1.0, 115],
  [21, 0.92, 75],
  [24, 0.98, 45],
];

export const GRID_PROFILES: GridProfile[] = [
  {
    id: 'day',
    title: 'Typical day',
    summary: 'One day of ordinary demand: a deep overnight dip, a morning ramp and an evening peak when prices are highest.',
    duration: 24 * 3600,
    noise: 15,
    day: TYPICAL_DAY,
  },
  {
    id: 'week',
    title: 'Working week',
    summary: 'Seven days: weekdays like the typical day, with lighter, cheaper weekends. Xenon planning matters.',
    duration: 7 * 24 * 3600,
    noise: 15,
    day: TYPICAL_DAY,
    dayScale: [
      { load: 1, price: 1 },
      { load: 1, price: 1.05 },
      { load: 1, price: 1 },
      { load: 0.98, price: 1.1 },
      { load: 0.97, price: 1 },
      { load: 0.85, price: 0.8 },
      { load: 0.82, price: 0.75 },
    ],
  },
  {
    id: 'volatile',
    title: 'Volatile market',
    summary: 'One day of large, frequent swings with price spikes. Hard on xenon, rods and the pressurizer.',
    duration: 24 * 3600,
    noise: 120,
    day: [
      [0, 0.95, 50],
      [2, 0.6, 25],
      [4, 0.8, 60],
      [6, 0.55, 20],
      [8, 0.95, 140],
      [10, 0.7, 55],
      [12, 0.98, 120],
      [14, 0.6, 30],
      [16, 0.9, 90],
      [18, 1.0, 180],
      [20, 0.7, 60],
      [22, 0.9, 85],
      [24, 0.95, 50],
    ],
  },
];

export const BLOCK_SECONDS = 15 * 60;
const RATED_MWE = 1000;
const MAX_TARGET = 980;
/** Starting from hot zero power, the grid allows this long to come on line before full dispatch. */
const STARTUP_GRACE = 3 * 3600;

// ---------------------------------------------------------------- Scoring constants

export const SCORE = {
  /** Imbalance tolerance, MWe: no charge within ± this. */
  tolerance: 20,
  /** Imbalance is charged at this multiple of the current price. */
  imbalanceFactor: 1.5,
  tripCost: 250_000,
  siCost: 1_000_000,
  /** Per second while any safety limit is violated. */
  violationCostPerSecond: 200,
  /** Per tonne of makeup water processed for dilution or boration. */
  boronCostPerTonne: 40,
  /** Difficulty multiplier contributions. */
  rodsManual: 0.3,
  pressureManual: 0.15,
  randomFaults: 0.5,
  autoDispatch: -0.2,
} as const;

/** Random faults: candidates (weight, repair time range in minutes). */
const RANDOM_FAULTS: { id: FaultId; weight: number; repairMin: [number, number] }[] = [
  { id: 'HEATERS_FAIL', weight: 3, repairMin: [30, 90] },
  { id: 'SPRAY_STUCK', weight: 2, repairMin: [10, 30] },
  { id: 'TAVG_HIGH', weight: 2, repairMin: [30, 60] },
  { id: 'PZR_P_LOW', weight: 2, repairMin: [30, 60] },
  { id: 'ROD_DROP', weight: 2, repairMin: [60, 120] },
  { id: 'RODS_STUCK', weight: 3, repairMin: [30, 90] },
  { id: 'AFW_FAIL', weight: 2, repairMin: [60, 180] },
  { id: 'PORV_STUCK', weight: 1, repairMin: [20, 40] },
  { id: 'TURBINE_TRIP', weight: 1, repairMin: [0, 0] },
  { id: 'RCP1_TRIP', weight: 1, repairMin: [60, 180] },
  { id: 'MFW_LOSS', weight: 1, repairMin: [30, 60] },
];
/** Mean time between random faults, s. */
const FAULT_MEAN_INTERVAL = 6 * 3600;

// ---------------------------------------------------------------- State

export interface GridBreakdown {
  revenue: number;
  imbalance: number;
  trips: number;
  si: number;
  violations: number;
  boron: number;
}

export interface GridRun {
  profile: string;
  start: 'power-100' | 'hot-zero-power';
  randomFaults: boolean;
  seed: number;
  /** RNG state for random faults (mulberry32). */
  rng: number;
  status: 'running' | 'complete';
  elapsed: number;
  money: GridBreakdown;
  tripCount: number;
  siCount: number;
  violationSeconds: number;
  /** Energy delivered and requested, MWh. */
  energy: number;
  requested: number;
  /** Time-weighted multiplier integral (Σ m·dt). */
  multiplierIntegral: number;
  wasTripped: boolean;
  wasSi: boolean;
  nextFaultAt: number;
  activeFaults: { id: string; until: number }[];
  /** Notable events for the shift log (newest last), with times. */
  log: { t: number; text: string }[];
}

// ---------------------------------------------------------------- Determinism helpers

/** mulberry32: returns [value in 0..1, next state]. */
function rand(state: number): [number, number] {
  let t = (state + 0x6d2b79f5) | 0;
  const next = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, next];
}

/** Stateless hash noise in [−1, 1] for (seed, block). */
function blockNoise(seed: number, block: number): number {
  return rand((seed ^ Math.imul(block + 1, 0x9e3779b1)) | 0)[0] * 2 - 1;
}

export const profileById = (id: string) => GRID_PROFILES.find((p) => p.id === id);

function interpDay(day: GridProfile['day'], hour: number, col: 1 | 2): number {
  for (let i = 0; i < day.length - 1; i++) {
    const a = day[i]!;
    const b = day[i + 1]!;
    if (hour >= a[0] && hour <= b[0]) return a[col] + ((b[col] - a[col]) * (hour - a[0])) / (b[0] - a[0]);
  }
  return day[day.length - 1]![col];
}

/** Dispatch target (MWe) and price ($/MWh) for the 15-minute block containing time t. */
export function dispatchAt(run: Pick<GridRun, 'profile' | 'seed' | 'start'>, t: number): { target: number; price: number } {
  const p = profileById(run.profile) ?? GRID_PROFILES[0]!;
  const block = Math.floor(t / BLOCK_SECONDS);
  const mid = (block + 0.5) * BLOCK_SECONDS;
  const day = Math.floor(mid / 86400);
  const hour = (mid % 86400) / 3600;
  const scale = p.dayScale?.[day % p.dayScale.length] ?? { load: 1, price: 1 };
  let target = interpDay(p.day, hour, 1) * scale.load * RATED_MWE + blockNoise(run.seed, block) * p.noise;
  if (run.start === 'hot-zero-power') target *= Math.min(1, mid / STARTUP_GRACE);
  target = Math.max(0, Math.min(MAX_TARGET, Math.round(target / 10) * 10));
  const price = Math.round(interpDay(p.day, hour, 2) * scale.price * (1 + 0.08 * blockNoise(run.seed + 7, block)));
  return { target, price };
}

// ---------------------------------------------------------------- Session control

export function newGridRun(profile: string, start: GridRun['start'], randomFaults: boolean, seed: number): GridRun {
  if (!profileById(profile)) throw new Error(`Unknown grid profile: ${profile}`);
  const run: GridRun = {
    profile,
    start,
    randomFaults,
    seed: seed | 0,
    rng: (seed ^ 0x5bd1e995) | 0,
    status: 'running',
    elapsed: 0,
    money: { revenue: 0, imbalance: 0, trips: 0, si: 0, violations: 0, boron: 0 },
    tripCount: 0,
    siCount: 0,
    violationSeconds: 0,
    energy: 0,
    requested: 0,
    multiplierIntegral: 0,
    wasTripped: false,
    wasSi: false,
    nextFaultAt: 0,
    activeFaults: [],
    log: [],
  };
  run.nextFaultAt = randomFaults ? drawInterval(run) : Infinity;
  return run;
}

function drawInterval(run: GridRun): number {
  const [u, next] = rand(run.rng);
  run.rng = next;
  // Exponential inter-arrival, at least 30 minutes.
  return run.elapsed + Math.max(1800, -Math.log(1 - u) * FAULT_MEAN_INTERVAL);
}

export function profit(run: GridRun): number {
  const m = run.money;
  return m.revenue - m.imbalance - m.trips - m.si - m.violations - m.boron;
}

export function averageMultiplier(run: GridRun): number {
  return run.elapsed > 0 ? run.multiplierIntegral / run.elapsed : 1;
}

/** Final score: profit scaled by the difficulty multiplier (losses are not scaled). */
export function score(run: GridRun): number {
  const p = profit(run);
  return p > 0 ? p * averageMultiplier(run) : p;
}

/** Safety-limit checks used for violation penalties. Returns the violated limits. */
export function violations(s: Unit1State): string[] {
  const v: string[] = [];
  if (tsat(s.pzr.p) - s.rcs.t[CORE]! < 15) v.push('Subcooling below 15 K');
  if (s.pzr.p < 14.2 || s.pzr.p > 16.4) v.push('Pressurizer pressure outside 14.2–16.4 MPa');
  if (fuelCentreline(s.core, axialPeak(s.axial)) > 2300) v.push('Fuel centreline above 2300 °C');
  if (powerRangePct(s.core.kinetics.n) > 103) v.push('Power above 103 %');
  if (s.pzr.porvOpen || s.pzr.safetyOpen || s.sec.sg.some((g) => g.safetyOpen)) v.push('Relief or safety valve open');
  return v;
}

/** Load setpoint the turbine should follow when auto-dispatch is on (null otherwise). */
export function autoDispatchSetpoint(s: Unit1State, inputs: Readonly<InputValues>): number | null {
  if (!s.grid || s.grid.status !== 'running' || !inputs['GRID.AUTO_DISPATCH']) return null;
  return dispatchAt(s.grid, s.grid.elapsed).target;
}

export function stepGrid(s: Unit1State, inputs: Readonly<InputValues>, dt: number, ctx: StepContext): void {
  const run = s.grid;
  if (!run || run.status !== 'running') return;
  const p = profileById(run.profile)!;
  const t = run.elapsed;
  const { target, price } = dispatchAt(run, t);
  const mwe = Math.max(0, s.sec.turbine.mwe);
  const h = dt / 3600;
  const log = (text: string) => {
    run.log.push({ t, text });
    if (run.log.length > 60) run.log.shift();
  };

  // Money
  run.money.revenue += mwe * price * h;
  const dev = Math.abs(mwe - target);
  if (dev > SCORE.tolerance) run.money.imbalance += (dev - SCORE.tolerance) * price * SCORE.imbalanceFactor * h;
  run.energy += mwe * h;
  run.requested += target * h;
  run.money.boron += ((s.cvcs.makeup * dt) / 1000) * SCORE.boronCostPerTonne;

  if (s.core.tripped && !run.wasTripped) {
    run.tripCount++;
    run.money.trips += SCORE.tripCost;
    log(`Reactor trip (−$${SCORE.tripCost.toLocaleString('en-US')})`);
  }
  run.wasTripped = s.core.tripped;
  if (s.esf.siActive && !run.wasSi) {
    run.siCount++;
    run.money.si += SCORE.siCost;
    log(`Safety injection (−$${SCORE.siCost.toLocaleString('en-US')})`);
  }
  run.wasSi = s.esf.siActive;
  if (violations(s).length) {
    run.violationSeconds += dt;
    run.money.violations += SCORE.violationCostPerSecond * dt;
  }

  // Difficulty multiplier (time-weighted)
  let m = 1;
  if (!s.rodCtl.auto) m += SCORE.rodsManual;
  if (!s.pressureAuto) m += SCORE.pressureManual;
  if (run.randomFaults) m += SCORE.randomFaults;
  if (inputs['GRID.AUTO_DISPATCH']) m += SCORE.autoDispatch;
  run.multiplierIntegral += m * dt;

  // Random faults and repairs
  for (const f of [...run.activeFaults]) {
    if (t >= f.until) {
      s.faults[f.id] = false;
      run.activeFaults = run.activeFaults.filter((a) => a !== f);
      const label = FAULTS.find((x) => x.id === f.id)?.label ?? f.id;
      ctx.emit({ kind: 'message', text: `Maintenance: ${label} found and repaired` });
      log(`Maintenance repaired: ${label}`);
    }
  }
  if (run.randomFaults && t >= run.nextFaultAt) {
    const candidates = RANDOM_FAULTS.filter((f) => !s.faults[f.id]);
    const total = candidates.reduce((a, f) => a + f.weight, 0);
    const draw = rand(run.rng);
    let u = draw[0];
    run.rng = draw[1];
    let pick = candidates[0];
    for (const c of candidates) {
      u -= c.weight / total;
      pick = c;
      if (u <= 0) break;
    }
    if (pick) {
      if (pick.id === 'TURBINE_TRIP') {
        // One-shot: handled by the caller's turbine trip path.
        s.faults.TURBINE_TRIP = true;
      } else {
        const [r, n2] = rand(run.rng);
        run.rng = n2;
        const [lo, hi] = pick.repairMin;
        s.faults[pick.id] = true;
        run.activeFaults.push({ id: pick.id, until: t + (lo + (hi - lo) * r) * 60 });
      }
    }
    run.nextFaultAt = drawInterval(run);
  }

  run.elapsed += dt;
  if (run.elapsed >= p.duration) {
    run.status = 'complete';
    log('Session complete');
    ctx.emit({ kind: 'message', text: `GRID SESSION COMPLETE: score $${Math.round(score(run)).toLocaleString('en-US')}` });
    ctx.emit({ kind: 'slowdown', reason: 'Grid session complete' });
  }
}

/** Session summary and forecast for the UI (serialised into GRID.STATE). */
export function gridSummary(s: Unit1State): string {
  const run = s.grid;
  if (!run) return '';
  const p = profileById(run.profile)!;
  const forecast: { t: number; target: number; price: number }[] = [];
  const firstBlock = Math.floor(run.elapsed / BLOCK_SECONDS);
  for (let b = firstBlock - 8; b < firstBlock + 24; b++) {
    if (b < 0) continue;
    const t = b * BLOCK_SECONDS;
    if (t >= p.duration) break;
    forecast.push({ t, ...dispatchAt(run, t) });
  }
  return JSON.stringify({
    profile: run.profile,
    title: p.title,
    start: run.start,
    randomFaults: run.randomFaults,
    status: run.status,
    elapsed: run.elapsed,
    duration: p.duration,
    money: run.money,
    profit: profit(run),
    multiplier: averageMultiplier(run),
    score: score(run),
    trips: run.tripCount,
    si: run.siCount,
    violationSeconds: run.violationSeconds,
    energy: run.energy,
    requested: run.requested,
    log: run.log.slice(-25),
    forecast,
  });
}
