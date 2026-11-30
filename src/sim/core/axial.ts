/**
 * Axial power shape (M11): one-group diffusion on 20 axial nodes over the
 * point-kinetics amplitude.
 *
 *   −D d²φ/dz² + φ = (1/λ)(1 + δ(z)) φ
 *
 * δ is each node's local reactivity relative to the core average: the rod
 * banks' absorber where it covers the node (rods enter from the top), the
 * moderator temperature (the coolant heats up from bottom to top, so the top
 * runs hotter), the fuel temperature, and xenon. The shape decides where the
 * power sits; how much reactivity there is stays with the point model
 * (core.ts), so rod worths, boron, the ECP and critical boron do not change.
 *
 * Xenon and iodine are followed per node at the local fission rate, so a
 * power change or a bank movement can start an axial xenon oscillation.
 */
import { AXIAL_EXTRAPOLATION, AXIAL_MIGRATION_AREA, AXIAL_NODES, BANKS, CORE_HEIGHT, ROD_STEPS, XENON_EQ100_PCM } from '../params';
import { dopplerCoefficient, moderatorCoefficient } from './feedback';
import { equilibriumPoisons, equilibriumXenon, shutdownPoisons, stepPoisons, type PoisonState } from './poisons';

const N = AXIAL_NODES;
const DZ = CORE_HEIGHT / N;
const XE_EQ_100 = equilibriumXenon(1);
/** Couplings: between nodes, and the leak through each end to an extrapolated boundary. */
const C_IN = AXIAL_MIGRATION_AREA / (DZ * DZ);
const C_END = AXIAL_MIGRATION_AREA / (DZ * (DZ / 2 + AXIAL_EXTRAPOLATION));
const POISON_INTERVAL = 1; // s

export interface AxialState {
  /** Relative power per node, bottom first, average 1. */
  power: number[];
  /** Flux (unnormalised) and eigenvalue of the last solve. */
  phi: number[];
  lambda: number;
  poisons: PoisonState[];
  poisonClock: number;
}

/** What the rest of the core tells the shape. */
export interface AxialInputs {
  rodPos: readonly number[];
  boronPpm: number;
  /** Core inlet and outlet coolant temperatures, °C. */
  tIn: number;
  tOut: number;
  /** Lumped fuel and moderator temperatures, °C (the point model's). */
  fuelAvg: number;
  modAvg: number;
}

// ---------------------------------------------------------------- Local reactivity

const delta = new Float64Array(N);

/** Fraction of node k (0 = bottom) covered by a bank inserted from the top to `inserted` m. */
function covered(k: number, inserted: number): number {
  const bottom = CORE_HEIGHT - inserted;
  const z0 = k * DZ;
  return Math.min(1, Math.max(0, (z0 + DZ - Math.max(z0, bottom)) / DZ));
}

function localReactivity(ax: AxialState, inp: AxialInputs): void {
  // Moderator: heats from inlet to outlet in proportion to the power below each point.
  let total = 0;
  for (const p of ax.power) total += p;
  const mtc = moderatorCoefficient(inp.modAvg, inp.boronPpm);
  const fdc = dopplerCoefficient(inp.fuelAvg);
  const fuelRise = inp.fuelAvg - inp.modAvg;
  let xeMean = 0;
  for (const p of ax.poisons) xeMean += p.xenon;
  xeMean /= N;
  let below = 0;
  let sum = 0;
  for (let k = 0; k < N; k++) {
    const mid = below + ax.power[k]! / 2;
    below += ax.power[k]!;
    const tMod = inp.tIn + (inp.tOut - inp.tIn) * (total > 0 ? mid / total : (k + 0.5) / N);
    const tFuel = tMod + fuelRise * ax.power[k]!;
    let rods = 0;
    for (let b = 0; b < BANKS.length; b++) rods -= BANKS[b]!.worthPcm * covered(k, (1 - inp.rodPos[b]! / ROD_STEPS) * CORE_HEIGHT);
    const xenon = (-XENON_EQ100_PCM * (ax.poisons[k]!.xenon - xeMean)) / XE_EQ_100;
    delta[k] = (rods + mtc * (tMod - inp.modAvg) + fdc * (tFuel - inp.fuelAvg) + xenon) * 1e-5;
    sum += delta[k]!;
  }
  // Only the shape matters here: remove the mean (the point model carries it).
  for (let k = 0; k < N; k++) delta[k] = delta[k]! - sum / N;
}

// ---------------------------------------------------------------- Eigenvalue solve (tridiagonal, Wielandt shift)

const diag = new Float64Array(N);
const cp = new Float64Array(N);
const rhs = new Float64Array(N);
const next = new Float64Array(N);

/** Solve (A − μF) x = b for the tridiagonal operator, in place into `next`. */
function thomas(mu: number): void {
  for (let k = 0; k < N; k++) diag[k] = 1 + (k > 0 ? C_IN : C_END) + (k < N - 1 ? C_IN : C_END) - mu * (1 + delta[k]!);
  // Forward sweep (off-diagonals are −C_IN).
  cp[0] = -C_IN / diag[0]!;
  next[0] = rhs[0]! / diag[0]!;
  for (let k = 1; k < N; k++) {
    const m = diag[k]! + C_IN * cp[k - 1]!;
    cp[k] = -C_IN / m;
    next[k] = (rhs[k]! + C_IN * next[k - 1]!) / m;
  }
  for (let k = N - 2; k >= 0; k--) next[k] = next[k]! - cp[k]! * next[k + 1]!;
}

export function solveAxial(ax: AxialState, iterations = 4): void {
  const mu = ax.lambda - 0.02;
  for (let it = 0; it < iterations; it++) {
    let fx = 0;
    for (let k = 0; k < N; k++) {
      rhs[k] = (1 + delta[k]!) * ax.phi[k]!;
      fx += rhs[k]!;
    }
    thomas(mu);
    let fy = 0;
    for (let k = 0; k < N; k++) fy += (1 + delta[k]!) * next[k]!;
    ax.lambda = mu + fx / fy;
    for (let k = 0; k < N; k++) ax.phi[k] = (next[k]! * N) / fy;
  }
  let mean = 0;
  for (let k = 0; k < N; k++) mean += ax.phi[k]! * (1 + delta[k]!);
  mean /= N;
  for (let k = 0; k < N; k++) ax.power[k] = (ax.phi[k]! * (1 + delta[k]!)) / mean;
}

// ---------------------------------------------------------------- Stepping and set-up

/** Advance the shape and the per-node poisons by `dt` at fission power `n`. */
export function stepAxial(ax: AxialState, inp: AxialInputs, n: number, dt: number): void {
  localReactivity(ax, inp);
  solveAxial(ax);
  ax.poisonClock += dt;
  if (ax.poisonClock >= POISON_INTERVAL - 1e-9) {
    for (let k = 0; k < N; k++) stepPoisons(ax.poisons[k]!, n * ax.power[k]!, ax.poisonClock);
    ax.poisonClock = 0;
  }
}

/**
 * An axial state in equilibrium with the plant: poisons from the power
 * history at each node's own power, the shape converged with them.
 */
export function initAxial(inp: AxialInputs, history: { kind: 'equilibrium'; power: number } | { kind: 'shutdown' }): AxialState {
  const ax: AxialState = {
    power: new Array<number>(N).fill(1),
    phi: new Array<number>(N).fill(1),
    lambda: 1,
    poisons: Array.from({ length: N }, () => (history.kind === 'equilibrium' ? equilibriumPoisons(history.power) : shutdownPoisons())),
    poisonClock: 0,
  };
  for (let pass = 0; pass < 60; pass++) {
    localReactivity(ax, inp);
    solveAxial(ax, 10);
    if (history.kind === 'equilibrium') {
      for (let k = 0; k < N; k++) {
        const eq = equilibriumPoisons(history.power * ax.power[k]!);
        const p = ax.poisons[k]!;
        p.iodine += (eq.iodine - p.iodine) * 0.5;
        p.xenon += (eq.xenon - p.xenon) * 0.5;
        p.promethium = eq.promethium;
        p.samarium = eq.samarium;
      }
    }
  }
  return ax;
}

// ---------------------------------------------------------------- Readings

/** Axial offset (top − bottom)/(top + bottom), %. */
export function axialOffset(ax: AxialState): number {
  let top = 0;
  let bottom = 0;
  for (let k = 0; k < N; k++) {
    if (k < N / 2) bottom += ax.power[k]!;
    else top += ax.power[k]!;
  }
  return ((top - bottom) / (top + bottom)) * 100;
}

/** Axial flux difference ΔI, % of rated power: the axial offset scaled by power. */
export const deltaI = (ax: AxialState, powerPct: number) => (axialOffset(ax) * powerPct) / 100;

/** Axial peaking factor Fz: the hottest node relative to the average. */
export const axialPeak = (ax: AxialState) => Math.max(...ax.power);
