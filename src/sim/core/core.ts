/**
 * The reactor core: rods, reactivity, point kinetics, decay heat, fuel/clad
 * temperatures, poisons and nuclear instruments. The surrounding plant
 * supplies boron concentration, moderator temperature and core flow.
 */
import {
  CORE_EXCESS_PCM,
  DECAY_HEAT_FRACTION,
  FUEL_CENTRELINE_FACTOR,
  FZ_REF,
  KINETICS_SUBSTEP,
  LAMBDA_PROMPT,
  NEUTRON_SOURCE,
  OVERLAP_COUNTER_MAX,
} from '../params';
import {
  decayHeatAfterShutdown,
  equilibriumDecayHeat,
  stepDecayHeat,
  totalDecayHeat,
  type DecayHeatState,
} from './decayHeat';
import { boronReactivity, dopplerReactivity, moderatorReactivity } from './feedback';
import { steadyFuel, stepFuel, type FuelState } from './fuel';
import { initNis, stepNis, type NisState } from './instruments';
import { kineticsEquilibrium, stepKinetics, type KineticsState } from './kinetics';
import {
  equilibriumPoisons,
  samariumReactivity,
  shutdownPoisons,
  stepPoisons,
  xenonReactivity,
  type PoisonState,
} from './poisons';
import { makeRods, stepRods, totalRodReactivity, type RodCommand, type RodState } from './rods';

export interface CoreState {
  kinetics: KineticsState;
  rods: RodState;
  poisons: PoisonState;
  decayHeat: DecayHeatState;
  fuel: FuelState;
  nis: NisState;
  /** Reactor trip latched: rods are dropping or held at the bottom. */
  tripped: boolean;
  /** Reactivity breakdown from the most recent step, pcm. */
  rho: Reactivity;
}

export interface Reactivity {
  excess: number;
  rods: number;
  boron: number;
  doppler: number;
  moderator: number;
  xenon: number;
  samarium: number;
  total: number;
}

/** Conditions the rest of the plant imposes on the core. */
export interface CoreBoundary {
  boronPpm: number;
  /** Average moderator (coolant) temperature in the core, °C. */
  modTemp: number;
  /** Core flow as a fraction of rated. */
  flowFrac: number;
  /** Extra rod reactivity, pcm (e.g. a dropped rod). */
  extraRodPcm?: number;
}

export function computeReactivity(core: Pick<CoreState, 'rods' | 'poisons' | 'fuel'>, b: CoreBoundary): Reactivity {
  const r = {
    excess: CORE_EXCESS_PCM,
    rods: totalRodReactivity(core.rods) + (b.extraRodPcm ?? 0),
    boron: boronReactivity(b.boronPpm),
    doppler: dopplerReactivity(core.fuel.fuel),
    moderator: moderatorReactivity(b.modTemp, b.boronPpm),
    xenon: xenonReactivity(core.poisons),
    samarium: samariumReactivity(core.poisons),
    total: 0,
  };
  r.total = r.excess + r.rods + r.boron + r.doppler + r.moderator + r.xenon + r.samarium;
  return r;
}

/** Fission power fraction (prompt + eventual decay share) from the neutron population. */
export const fissionPower = (core: CoreState) => core.kinetics.n;

/** Total core thermal power as a fraction of rated: prompt fission energy plus decay heat. */
export function thermalPower(core: CoreState): number {
  return (1 - DECAY_HEAT_FRACTION) * core.kinetics.n + totalDecayHeat(core.decayHeat);
}

export const decayHeatPower = (core: CoreState) => totalDecayHeat(core.decayHeat);

/** Estimated peak fuel centreline temperature, °C, scaled by the axial peak `fz` (the calibration is at FZ_REF). */
export function fuelCentreline(core: CoreState, fz = FZ_REF): number {
  return core.fuel.clad + FUEL_CENTRELINE_FACTOR * (core.fuel.fuel - core.fuel.clad) * (fz / FZ_REF);
}

/** k-effective from total reactivity. */
export const keff = (rhoPcm: number) => 1 / (1 - rhoPcm * 1e-5);

/** Advance the core. Returns heat delivered to the coolant this step, as a fraction of rated power. */
export function stepCore(core: CoreState, rodCmd: RodCommand, b: CoreBoundary, dt: number): number {
  stepRods(core.rods, rodCmd, core.tripped, dt);
  core.rho = computeReactivity(core, b);
  const n0 = core.kinetics.n;
  stepKinetics(core.kinetics, core.rho.total * 1e-5, NEUTRON_SOURCE, dt, KINETICS_SUBSTEP);
  // Step-average fission power drives the slower processes.
  const nAvg = 0.5 * (n0 + core.kinetics.n);
  stepDecayHeat(core.decayHeat, nAvg, dt);
  const toCoolant = stepFuel(core.fuel, thermalPower(core), b.modTemp, b.flowFrac, dt);
  stepPoisons(core.poisons, nAvg, dt);
  stepNis(core.nis, core.kinetics.n, dt);
  return toCoolant;
}

// ---------------------------------------------------------------- Initial conditions

export interface CoreInitSpec {
  /**
   * Neutron population. Use `'source'` for a subcritical core sitting at its
   * source-multiplied level.
   */
  n: number | 'source';
  shutdownBanksOut: boolean;
  overlapCounter: number;
  modTemp: number;
  flowFrac: number;
  /** Power history used for poisons and decay heat. */
  history: { kind: 'equilibrium'; power: number } | { kind: 'shutdown'; daysSince: number };
  /**
   * How boron is chosen: make the core critical at this rod configuration, or
   * at a different control-bank position via `atOverlapCounter` (e.g. hot
   * standby boron is set for criticality at the ECP) (`critical`); or make it
   * hold this reactivity (pcm) with all rods withdrawn (`aroReactivity`).
   */
  boron: { kind: 'critical'; atOverlapCounter?: number } | { kind: 'aroReactivity'; pcm: number };
}

export interface CoreInit {
  core: CoreState;
  boronPpm: number;
}

export function initCore(spec: CoreInitSpec): CoreInit {
  const poisons =
    spec.history.kind === 'equilibrium' ? equilibriumPoisons(spec.history.power) : shutdownPoisons();
  const decayHeat =
    spec.history.kind === 'equilibrium'
      ? equilibriumDecayHeat(spec.history.power)
      : decayHeatAfterShutdown(1, spec.history.daysSince * 86400);
  const rods = makeRods(spec.shutdownBanksOut, spec.overlapCounter);

  const nGuess = spec.n === 'source' ? 1e-9 : spec.n;
  const thermal = (1 - DECAY_HEAT_FRACTION) * nGuess + decayHeat.reduce((a, v) => a + v, 0);
  const fuel = steadyFuel(thermal, spec.modTemp, spec.flowFrac);

  // Reactivity is linear in boron (boron worth plus the boron-dependent MTC), so
  // two evaluations give the exact solution.
  const rhoAt = (ppm: number, r: RodState) =>
    computeReactivity({ rods: r, poisons, fuel }, { boronPpm: ppm, modTemp: spec.modTemp, flowFrac: spec.flowFrac }).total;
  const solve = (target: number, r: RodState) => {
    const r0 = rhoAt(0, r);
    const r1 = rhoAt(1000, r);
    return Math.max(0, ((target - r0) * 1000) / (r1 - r0));
  };

  let boronPpm: number;
  if (spec.boron.kind === 'critical') {
    // Hold the requested n exactly with the source: ρ = −SΛ/n (≈ 0).
    const target = spec.n === 'source' ? 0 : (-NEUTRON_SOURCE * LAMBDA_PROMPT) / spec.n / 1e-5;
    const at = spec.boron.atOverlapCounter;
    boronPpm = solve(target, at === undefined ? rods : makeRods(spec.shutdownBanksOut, at));
  } else {
    boronPpm = solve(spec.boron.pcm, makeRods(true, OVERLAP_COUNTER_MAX));
  }

  const rho = computeReactivity({ rods, poisons, fuel }, { boronPpm, modTemp: spec.modTemp, flowFrac: spec.flowFrac });
  let n = nGuess;
  if (spec.n === 'source') {
    if (rho.total >= 0) throw new Error('Source-level initial condition must be subcritical');
    n = (NEUTRON_SOURCE * LAMBDA_PROMPT) / (-rho.total * 1e-5);
  }
  const core: CoreState = {
    kinetics: kineticsEquilibrium(n),
    rods,
    poisons,
    decayHeat,
    fuel: steadyFuel((1 - DECAY_HEAT_FRACTION) * n + decayHeat.reduce((a, v) => a + v, 0), spec.modTemp, spec.flowFrac),
    nis: initNis(n),
    tripped: false,
    rho,
  };
  return { core, boronPpm };
}
