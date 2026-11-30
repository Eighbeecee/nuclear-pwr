/** Unit 1 reactor protection and engineered safety features, wired to plant state. */
import {
  activeTrips,
  permissives,
  siSignal,
  TRIPS,
  updateLowSetpointBlock,
  type Permissives,
  type RpsSignals,
} from '../../control/rps';
import type { InputValues, StepContext } from '../../engine/types';
import { intermediateRangeAmps, powerRangePct, sourceRangeCps } from '../core/instruments';
import {
  FW_ISOLATION_TAVG,
  LOOP_FLOW_RATED,
  N_LOOPS,
  RATED_LOOP_DT,
  RWST_BORON_PPM,
  SG_LEVEL_HIGH_HIGH,
  SI_MAX_FLOW,
  SI_SHUTOFF_P,
} from '../params';
import { CL, coreFlowFrac, HL, loopTavg } from '../primary/rcs';
import { sgLevels } from '../secondary/secondary';
import type { Unit1State } from './state';
import { deltaI } from '../core/axial';

/** Axial flux difference ΔI from the ex-core detectors, % of rated. */
export const plantAfd = (s: Unit1State) => deltaI(s.axial, powerRangePct(s.core.kinetics.n));

/** Largest loop ΔT as % of rated full-power ΔT. */
export function loopDtPct(s: Unit1State): number {
  let m = 0;
  for (let i = 0; i < N_LOOPS; i++) m = Math.max(m, s.rcs.t[HL(i)]! - s.rcs.t[CL(i)]!);
  return (m / RATED_LOOP_DT) * 100;
}

export function rpsSignals(s: Unit1State, manual: boolean): RpsSignals {
  const n = s.core.kinetics.n;
  return {
    manual,
    srCps: sourceRangeCps(n),
    irAmps: intermediateRangeAmps(n),
    prPct: powerRangePct(n),
    pzrPressure: s.pzr.p,
    pzrLevel: s.pzr.level,
    coreFlowPct: coreFlowFrac(s.rcs) * 100,
    loopFlowPct: s.rcs.flow.map((w) => (w / LOOP_FLOW_RATED) * 100),
    sgLevels: sgLevels(s.sec),
    turbineTripped: !s.sec.turbine.latched,
    lowSetpointsBlocked: s.rps.lowSetpointsBlocked,
    tavg: loopTavg(s.rcs),
    loopDtPct: loopDtPct(s),
    afd: plantAfd(s),
    siActive: s.esf.siActive,
  };
}

export function plantPermissives(s: Unit1State): Permissives {
  const n = s.core.kinetics.n;
  return permissives({ irAmps: intermediateRangeAmps(n), prPct: powerRangePct(n), pzrPressure: s.pzr.p });
}

/**
 * Safety injection and feedwater isolation, evaluated before the plant steps.
 * Returns the SI flow (kg/s) for this step.
 */
export function stepEsf(s: Unit1State, inputs: Readonly<InputValues>, ctx: StepContext): number {
  const e = s.esf;
  const perm = plantPermissives(s);
  e.siBlocked = Boolean(inputs['ESF.SI.BLOCK']) && perm.p11;
  const auto = siSignal(s.pzr.p, e.siBlocked);
  const manual = Boolean(inputs['ESF.SI.MANUAL']);
  if (!e.siActive && (auto || (manual && !e.prevSiManual))) {
    e.siActive = true;
    e.siCause = auto ?? 'Manual';
    ctx.emit({ kind: 'message', text: `SAFETY INJECTION: ${e.siCause}` });
    ctx.emit({ kind: 'slowdown', reason: 'Safety injection' });
  }
  e.prevSiManual = manual;
  const reset = Boolean(inputs['ESF.SI.RESET']);
  if (reset && !e.prevSiReset && e.siActive) {
    if (auto) ctx.emit({ kind: 'message', text: `SI reset refused: ${auto}` });
    else {
      e.siActive = false;
      e.siCause = '';
      ctx.emit({ kind: 'message', text: 'Safety injection reset; SI pumps stopped' });
    }
  }
  e.prevSiReset = reset;

  // Feedwater isolation: SI, SG high-high level, or reactor trip with low Tavg (latched until trip reset).
  if (s.core.tripped && loopTavg(s.rcs) < FW_ISOLATION_TAVG) e.fwiLowTavg = true;
  const hiHi = sgLevels(s.sec).some((l) => l > SG_LEVEL_HIGH_HIGH);
  const was = e.fwIsolated;
  e.fwIsolated = e.siActive || hiHi || e.fwiLowTavg;
  if (e.fwIsolated && !was) {
    const why = e.siActive ? 'safety injection' : hiHi ? 'SG high-high level' : 'reactor trip with low Tavg';
    ctx.emit({ kind: 'message', text: `Main feedwater isolated: ${why}` });
  }

  // High-head SI pumps: flow falls to zero at their shutoff head.
  e.siFlow = e.siActive ? SI_MAX_FLOW * Math.sqrt(Math.max(0, 1 - s.pzr.p / SI_SHUTOFF_P)) : 0;
  return e.siFlow;
}

/** Reactor protection, evaluated after the plant steps. */
export function stepRps(s: Unit1State, inputs: Readonly<InputValues>, ctx: StepContext): void {
  const r = s.rps;
  const perm = plantPermissives(s);
  r.lowSetpointsBlocked = updateLowSetpointBlock(r.lowSetpointsBlocked, perm, s.sec.turbine.breaker);
  const trips = activeTrips(rpsSignals(s, Boolean(inputs['RPS.MANUAL_TRIP'])), perm);
  r.active = trips;
  if (trips.length && !s.core.tripped) {
    s.core.tripped = true;
    r.firstOut = trips[0]!;
    ctx.emit({ kind: 'message', text: `REACTOR TRIP: ${TRIPS[r.firstOut]}` });
    ctx.emit({ kind: 'slowdown', reason: `Reactor trip (${TRIPS[r.firstOut]})` });
  }
  const reset = Boolean(inputs['RPS.RESET']);
  if (reset && !r.prevReset && s.core.tripped) {
    if (trips.length) {
      ctx.emit({ kind: 'message', text: `Trip reset refused: ${trips.map((t) => TRIPS[t]).join(', ')}` });
    } else {
      s.core.tripped = false;
      r.firstOut = '';
      s.esf.fwiLowTavg = false;
      ctx.emit({ kind: 'message', text: 'Reactor trip reset' });
    }
  }
  r.prevReset = reset;
}

export const SI_BORON_PPM = RWST_BORON_PPM;
