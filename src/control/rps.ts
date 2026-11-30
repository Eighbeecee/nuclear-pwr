/**
 * Reactor protection system and engineered safety features (simplified).
 *
 * Permissives are automatic (no manual block switches, except the SI block
 * below P-11):
 *   P-6  intermediate range above 1e-10 A   → source range trip blocked
 *   P-10 power range above 10 %             → at-power trips (P-7) enabled. The IR and
 *                                             PR low-setpoint (25 %) trips are blocked when
 *                                             the generator comes on line above P-10, and
 *                                             stay blocked until power falls below P-10 (on a
 *                                             real plant the operator blocks them by hand).
 *   P-8  power range above 35 %             → single-loop low-flow trip enabled
 *   P-9  power range above 50 %             → turbine trip causes reactor trip
 *   P-11 pressurizer pressure below 13.8 MPa → low-pressure SI may be blocked
 */
import {
  IR_AMPS_PER_N,
  OPDT_K4,
  OPDT_K5,
  AFD_TARGET,
  OTDT_FDI_DEADBAND,
  OTDT_FDI_SLOPE,
  OTDT_K1,
  OTDT_K2,
  OTDT_K3,
  P10_PR_PCT,
  P11_PRESSURE,
  P6_IR_AMPS,
  P8_PR_PCT,
  P9_PR_PCT,
  RCS_P_NOMINAL,
  SG_LEVEL_LOW_LOW,
  SI_LOW_PRESSURE,
  TAVG_HFP,
  TRIP_IR_PCT,
  TRIP_LOW_FLOW_PCT,
  TRIP_PR_HIGH_PCT,
  TRIP_PR_LOW_PCT,
  TRIP_PZR_HIGH_LEVEL,
  TRIP_PZR_HIGH_P,
  TRIP_PZR_LOW_P,
  TRIP_SR_CPS,
} from '../sim/params';

export interface RpsSignals {
  manual: boolean;
  srCps: number;
  irAmps: number;
  prPct: number;
  pzrPressure: number;
  pzrLevel: number;
  coreFlowPct: number;
  loopFlowPct: readonly number[];
  sgLevels: readonly number[];
  turbineTripped: boolean;
  /** Low-setpoint (IR, PR low) trips blocked: latched by the caller, see `updateLowSetpointBlock`. */
  lowSetpointsBlocked: boolean;
  tavg: number;
  /** Largest loop ΔT as % of rated. */
  loopDtPct: number;
  /** Axial flux difference ΔI, % of rated (for the overtemperature ΔT penalty). */
  afd?: number;
  siActive: boolean;
}

export interface Permissives {
  p6: boolean;
  p8: boolean;
  p9: boolean;
  p10: boolean;
  p11: boolean;
}

export function permissives(sig: Pick<RpsSignals, 'irAmps' | 'prPct' | 'pzrPressure'>): Permissives {
  return {
    p6: sig.irAmps > P6_IR_AMPS,
    p8: sig.prPct > P8_PR_PCT,
    p9: sig.prPct > P9_PR_PCT,
    p10: sig.prPct > P10_PR_PCT,
    p11: sig.pzrPressure < P11_PRESSURE,
  };
}

export const TRIPS = {
  MANUAL: 'Manual trip',
  SR_HIGH: 'Source range high flux',
  IR_HIGH: 'Intermediate range high flux',
  PR_LOW: 'Power range high flux (low setpoint)',
  PR_HIGH: 'Power range high flux',
  OTDT: 'Overtemperature ΔT',
  OPDT: 'Overpower ΔT',
  PZR_P_HIGH: 'Pressurizer pressure high',
  PZR_P_LOW: 'Pressurizer pressure low',
  PZR_L_HIGH: 'Pressurizer level high',
  FLOW_LOW: 'RCS flow low',
  SG_LOW_LOW: 'SG level low-low',
  TURBINE: 'Turbine trip',
  SI: 'Safety injection',
} as const;
export type TripId = keyof typeof TRIPS;

/**
 * Overtemperature ΔT setpoint, % of rated ΔT (protects against DNB). A large axial flux
 * difference (power skewed to the top or bottom) reduces it: the f(ΔI) penalty.
 */
export function otdtSetpoint(tavg: number, pzrPressure: number, afd = AFD_TARGET): number {
  const skew = Math.max(0, Math.abs(afd - AFD_TARGET) - OTDT_FDI_DEADBAND);
  return Math.min(120, OTDT_K1 - OTDT_K2 * (tavg - TAVG_HFP) + OTDT_K3 * (pzrPressure - RCS_P_NOMINAL)) - OTDT_FDI_SLOPE * skew;
}

/** Overpower ΔT setpoint, % of rated ΔT (protects against excessive kW/m). */
export function opdtSetpoint(tavg: number): number {
  return OPDT_K4 - OPDT_K5 * Math.max(0, tavg - TAVG_HFP);
}

/** All trip signals currently present, in priority order. */
export function activeTrips(sig: RpsSignals, perm: Permissives): TripId[] {
  const t: TripId[] = [];
  if (sig.manual) t.push('MANUAL');
  if (sig.siActive) t.push('SI');
  if (!perm.p6 && sig.srCps > TRIP_SR_CPS) t.push('SR_HIGH');
  if (!sig.lowSetpointsBlocked && sig.prPct > TRIP_PR_LOW_PCT) t.push('PR_LOW');
  if (!sig.lowSetpointsBlocked && sig.irAmps > (TRIP_IR_PCT / 100) * IR_AMPS_PER_N) t.push('IR_HIGH');
  if (sig.prPct > TRIP_PR_HIGH_PCT) t.push('PR_HIGH');
  if (sig.loopDtPct > otdtSetpoint(sig.tavg, sig.pzrPressure, sig.afd)) t.push('OTDT');
  if (sig.loopDtPct > opdtSetpoint(sig.tavg)) t.push('OPDT');
  if (sig.pzrPressure > TRIP_PZR_HIGH_P) t.push('PZR_P_HIGH');
  if (perm.p10 && sig.pzrPressure < TRIP_PZR_LOW_P) t.push('PZR_P_LOW');
  if (perm.p10 && sig.pzrLevel > TRIP_PZR_HIGH_LEVEL) t.push('PZR_L_HIGH');
  const loopLow = sig.loopFlowPct.some((f) => f < TRIP_LOW_FLOW_PCT);
  if ((perm.p10 && sig.coreFlowPct < TRIP_LOW_FLOW_PCT) || (perm.p8 && loopLow)) t.push('FLOW_LOW');
  if (sig.sgLevels.some((l) => l < SG_LEVEL_LOW_LOW)) t.push('SG_LOW_LOW');
  if (perm.p9 && sig.turbineTripped) t.push('TURBINE');
  return t;
}

/** Low-setpoint trip block: set when on line above P-10, held until power drops below P-10. */
export function updateLowSetpointBlock(blocked: boolean, perm: Permissives, generatorOnline: boolean): boolean {
  if (!perm.p10) return false;
  return blocked || generatorOnline;
}

/** Automatic safety injection signal, if any. */
export function siSignal(pzrPressure: number, blocked: boolean): string | undefined {
  if (pzrPressure < SI_LOW_PRESSURE && !(blocked && pzrPressure < P11_PRESSURE)) return 'Pressurizer pressure low';
  return undefined;
}
