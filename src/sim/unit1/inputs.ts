/**
 * Operator controls. Kept deliberately short: routine plumbing (letdown, makeup
 * tanks, feedwater valves, relief valves) runs automatically, so the operator
 * makes the decisions that matter.
 */
import { MAN_AUTO_OPTIONS, MODE_AUTO } from '../../control/pzrControl';
import type { InputDef } from '../../engine/types';
import { ROD_SELECT_CONTROL_SEQ, ROD_SELECT_OPTIONS } from '../core/rods';
import { RCS_P_NOMINAL, ROD_SPEED_MANUAL, ROD_SPEED_MAX, ROD_SPEED_MIN } from '../params';
import { PORV_AUTO } from '../primary/pressurizer';
import { SECONDARY_INPUTS } from '../secondary/secondary';

const PORV_OPTIONS = [
  { value: 0, label: 'Closed' },
  { value: PORV_AUTO, label: 'Auto' },
  { value: 2, label: 'Open' },
];

export const INPUTS: InputDef[] = [
  // Reactor
  { id: 'ROD.MODE', label: 'Rod control', group: 'Reactor', kind: 'select', options: MAN_AUTO_OPTIONS, default: MODE_AUTO },
  { id: 'ROD.SELECT', label: 'Manual rods: bank', group: 'Reactor', kind: 'select', options: ROD_SELECT_OPTIONS, default: ROD_SELECT_CONTROL_SEQ },
  { id: 'ROD.OUT', label: 'Rods OUT', group: 'Reactor', kind: 'button', default: false },
  { id: 'ROD.IN', label: 'Rods IN', group: 'Reactor', kind: 'button', default: false },
  { id: 'ROD.MAN_SPEED', label: 'Manual rod speed', group: 'Reactor', unit: 'steps/min', kind: 'analog', min: ROD_SPEED_MIN, max: ROD_SPEED_MAX, step: 4, default: ROD_SPEED_MANUAL },
  { id: 'CVCS.BORON.TARGET', label: 'Boron target', group: 'Reactor', unit: 'ppm', kind: 'analog', min: 0, max: 2500, step: 1, default: 1000 },
  // Protection and alarms
  { id: 'RPS.MANUAL_TRIP', label: 'Reactor trip', group: 'Protection', kind: 'button', default: false },
  { id: 'RPS.RESET', label: 'Reactor trip reset', group: 'Protection', kind: 'button', default: false },
  { id: 'ESF.SI.MANUAL', label: 'Safety injection', group: 'Protection', kind: 'button', default: false },
  { id: 'ESF.SI.RESET', label: 'SI reset', group: 'Protection', kind: 'button', default: false },
  { id: 'ESF.SI.BLOCK', label: 'Block low-pressure SI (below 13.8 MPa)', group: 'Protection', kind: 'switch', default: false },
  { id: 'ALARM.ACK', label: 'Acknowledge alarms', group: 'Protection', kind: 'button', default: false },
  // Primary
  { id: 'RCP.1.RUN', label: 'RCP 1', group: 'Primary', kind: 'switch', default: true },
  { id: 'RCP.2.RUN', label: 'RCP 2', group: 'Primary', kind: 'switch', default: true },
  { id: 'PZR.PRESS.MODE', label: 'Pressure control', group: 'Primary', kind: 'select', options: MAN_AUTO_OPTIONS, default: MODE_AUTO },
  { id: 'PZR.PRESS.SP', label: 'Pressure setpoint', group: 'Primary', unit: 'MPa', kind: 'analog', min: 1.5, max: 16.0, step: 0.01, default: RCS_P_NOMINAL },
  { id: 'PZR.HEATERS', label: 'Heaters (manual)', group: 'Primary', unit: '%', kind: 'analog', min: 0, max: 100, step: 1, default: 20 },
  { id: 'PZR.SPRAY', label: 'Spray (manual)', group: 'Primary', unit: '%', kind: 'analog', min: 0, max: 100, step: 1, default: 0 },
  { id: 'PZR.PORV', label: 'PORVs', group: 'Primary', kind: 'select', options: PORV_OPTIONS, default: PORV_AUTO },
  { id: 'PZR.BLOCK', label: 'PORV block valves open', group: 'Primary', kind: 'switch', default: true },
  { id: 'RHR.RUN', label: 'RHR (cools to cold shutdown)', group: 'Primary', kind: 'switch', default: false },
  ...SECONDARY_INPUTS,
  // Grid
  { id: 'GRID.AUTO_DISPATCH', label: 'Follow grid dispatch automatically', group: 'Grid', kind: 'switch', default: false },
];
