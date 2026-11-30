/** Unit 1 plant state: everything needed to save, restore and step the plant. */
import type { AnnunciatorState } from '../../control/annunciator';
import type { LevelCtlState, PressureCtlState } from '../../control/pzrControl';
import type { RodCtlState } from '../../control/rodControl';
import type { TripId } from '../../control/rps';
import type { AxialState } from '../core/axial';
import type { CoreState } from '../core/core';
import type { CvcsState } from '../primary/cvcs';
import type { PzrState } from '../primary/pressurizer';
import type { RcsState } from '../primary/rcs';
import type { SecondaryState } from '../secondary/secondary';
import type { InvMState } from './aids';
import type { GridRun } from './grid';
import type { TutorialRun } from './tutorialRunner';
import type { AdvisorState } from './advisor';

export interface RpsState {
  /** First trip signal that tripped the reactor (empty when not tripped). */
  firstOut: TripId | '';
  /** All trip signals present on the last step. */
  active: TripId[];
  /** IR and PR low-setpoint trips blocked (latched above P-10). */
  lowSetpointsBlocked: boolean;
  prevReset: boolean;
}

export interface EsfState {
  siActive: boolean;
  siCause: string;
  /** Low-pressure SI signal blocked (operator block, effective below P-11). */
  siBlocked: boolean;
  /** Low-Tavg feedwater isolation latched after a reactor trip (cleared by trip reset). */
  fwiLowTavg: boolean;
  fwIsolated: boolean;
  siFlow: number;
  prevSiManual: boolean;
  prevSiReset: boolean;
}

export interface RhrState {
  inService: boolean;
  /** Cooldown target that ramps down to cold shutdown temperature, °C. */
  target: number;
  integral: number;
  flow: number;
}

export interface LeakState {
  /** Small-break LOCA flow out of the RCS, kg/s, and total lost, kg. */
  loca: number;
  locaTotal: number;
  /** Ruptured SG tube flow into SG 1, kg/s, and total, kg. */
  sgtr: number;
  sgtrTotal: number;
}

export interface ObjectiveRun {
  done: boolean;
  /** Seconds the condition has held continuously. */
  held: number;
}

export interface ScenarioRun {
  id: string;
  status: 'running' | 'passed' | 'failed';
  /** Why the scenario ended, or the latest hint. */
  message: string;
  objectives: ObjectiveRun[];
  firedEvents: number[];
  /** Faults the scenario injected, with times, for the debrief. */
  faultLog: string[];
  /** Accumulator for the once-per-second objective check. */
  checkClock: number;
}

export interface Unit1State {
  core: CoreState;
  /** Axial power shape and per-node xenon (M11). */
  axial: AxialState;
  rcs: RcsState;
  pzr: PzrState;
  cvcs: CvcsState;
  sec: SecondaryState;
  pressureCtl: PressureCtlState;
  levelCtl: LevelCtlState;
  rodCtl: RodCtlState;
  rps: RpsState;
  esf: EsfState;
  rhr: RhrState;
  ann: AnnunciatorState;
  /** RCS boron concentration, ppm. */
  boron: number;
  /** Pressurizer pressure setpoint in use, MPa (for deviation alarms). */
  pzrSetpoint: number;
  /** Heat delivered to the coolant by the core last step, MW. */
  coreHeat: number;
  /** Rod motion last step, steps/min (signed), for display. */
  rodSpeed: number;
  /** Latches so interlock messages are not repeated every step. */
  notices: Record<string, boolean>;
  /** Active faults (see faults.ts). */
  faults: Record<string, boolean>;
  leaks: LeakState;
  /** PORV block valves closed by the operator. */
  porvBlockClosed: boolean;
  /** Active scenario, if any. */
  scenario: ScenarioRun | null;
  /** Active grid session, if any. */
  grid: GridRun | null;
  /** Pressurizer pressure control in automatic (for the difficulty multiplier). */
  pressureAuto: boolean;
  /** Active tutorial, if any. */
  tutorial: TutorialRun | null;
  /** Inverse count rate (1/M) data for the approach to criticality. */
  invm: InvMState;
  /** Contextual hints (advisor.ts). */
  advisor: AdvisorState;
}

export const rcsTotalMass = (s: Unit1State) => s.rcs.liquidMass + s.pzr.m;
