/** One fixed step of the whole plant. */
import { stepAnnunciator } from '../../control/annunciator';
import { levelProgram, MODE_AUTO, stepLevelCtl, stepPressureCtl } from '../../control/pzrControl';
import { autoRodDemand } from '../../control/rodControl';
import type { InputValues, StepContext } from '../../engine/types';
import { stepCore } from '../core/core';
import { powerRangePct } from '../core/instruments';
import { ROD_SELECT_CONTROL_SEQ } from '../core/rods';
import {
  N_LOOPS,
  PZR_HEATER_BACKUP_MW,
  PZR_HEATER_CUTOFF_LEVEL,
  PZR_HEATER_PROP_MW,
  PZR_SPRAY_BYPASS,
  PZR_SPRAY_MAX,
  RATED_THERMAL_MW,
  RCP_MIN_START_PRESSURE,
  RHR_MAX_PRESSURE,
  RHR_MAX_TEMP,
  ROD_SPEED_MANUAL,
  ROD_SPEED_MAX,
  ROD_SPEED_MIN,
  ROD_STOP_PR_PCT,
  RWST_BORON_PPM,
  RWST_TEMP,
  T_COLD_SHUTDOWN,
} from '../params';
import { stepCvcs } from '../primary/cvcs';
import { applyFlashingFloor, stepPzr } from '../primary/pressurizer';
import { stepAxial } from '../core/axial';
import { CL, CORE, coreFlowFrac, coreModTemp, HL, loopTavg, LP, removeHotEnergy, stepPumps, stepRcs, UP } from '../primary/rcs';
import {
  secondaryPostStep,
  secondaryPreStep,
  sgCoverage,
  sgSaturationTemps,
  trefFor,
  turbineLoad,
} from '../secondary/secondary';
import { hL, psat, tsat } from '../water/water';
import { activeAlarms, ALARMS } from './alarms';
import {
  DROPPED_ROD_PCM,
  fault,
  MSLB_K,
  PZR_P_FAULT_BIAS,
  SBLOCA_K,
  SGTR_K,
  TAVG_FAULT_BIAS,
} from './faults';
import { autoDispatchSetpoint, stepGrid } from './grid';
import { stepScenario } from './scenarioRunner';
import { stepInvM } from './aids';
import { stepTutorial } from './tutorialRunner';
import { stepAdvisor } from './advisor';
import { tripTurbine } from '../secondary/turbine';
import { stepEsf, stepRps } from './protection';
import { rcsTotalMass, type Unit1State } from './state';

/** RHR cooldown rate limit, K/s (about 25 K/h), and controller tuning. */
const RHR_COOLDOWN_RATE = 25 / 3600;
const RHR_KP = 0.1; // flow fraction per K
const RHR_TI = 600; // s

/** Emit a message once while `active`; re-arms when it clears. */
function notice(s: Unit1State, ctx: StepContext, key: string, active: boolean, text: string): void {
  if (active && !s.notices[key]) ctx.emit({ kind: 'message', text });
  s.notices[key] = active;
}

export function stepPlant(s: Unit1State, inputs: Readonly<InputValues>, dt: number, ctx: StepContext): void {
  const rcs = s.rcs;
  const pzr = s.pzr;

  // --- Reactor coolant pumps (start interlock on RCS pressure)
  for (let i = 0; i < N_LOOPS; i++) {
    const lostPower = fault(s, 'LOOP') || (i === 0 && fault(s, 'RCP1_TRIP'));
    if (lostPower && rcs.pumpRunning[i]) ctx.emit({ kind: 'message', text: `RCP ${i + 1} tripped` });
    const cmd = Boolean(inputs[`RCP.${i + 1}.RUN`]) && !lostPower;
    const blocked = cmd && !rcs.pumpRunning[i] && pzr.p < RCP_MIN_START_PRESSURE;
    notice(s, ctx, `rcp${i}`, blocked, `RCP ${i + 1} start blocked: RCS pressure below ${RCP_MIN_START_PRESSURE} MPa`);
    if (!cmd) rcs.pumpRunning[i] = false;
    else if (!blocked) {
      if (!rcs.pumpRunning[i]) ctx.emit({ kind: 'message', text: `RCP ${i + 1} started` });
      rcs.pumpRunning[i] = true;
    }
  }
  stepPumps(rcs, dt);

  // --- RHR: interlocked on pressure and temperature; cools toward cold shutdown at a limited rate
  const rhr = s.rhr;
  const tLp = rcs.t[LP]!;
  if (!inputs['RHR.RUN']) rhr.inService = false;
  else if (rhr.inService && pzr.p > RHR_MAX_PRESSURE) {
    rhr.inService = false;
    ctx.emit({ kind: 'message', text: 'RHR isolated: RCS pressure high' });
  } else if (!rhr.inService) {
    const blocked = pzr.p > RHR_MAX_PRESSURE || rcs.t[CORE]! > RHR_MAX_TEMP;
    notice(s, ctx, 'rhr', blocked, 'RHR cannot be placed in service: RCS pressure or temperature too high');
    if (!blocked) {
      rhr.inService = true;
      rhr.target = tLp;
      rhr.integral = 0;
      ctx.emit({ kind: 'message', text: 'RHR in service' });
    }
  }
  if (rhr.inService) {
    rhr.target = Math.max(T_COLD_SHUTDOWN, Math.min(rhr.target, tLp) - RHR_COOLDOWN_RATE * dt);
    const err = tLp - rhr.target;
    const raw = RHR_KP * err + rhr.integral;
    if (raw > 0 && raw < 1) rhr.integral += ((RHR_KP / RHR_TI) * err) * dt;
    rhr.flow = Math.min(1, Math.max(0, raw));
  } else rhr.flow = 0;

  // --- Engineered safety features (SI and feedwater isolation)
  const siFlow = stepEsf(s, inputs, ctx);

  // --- Pressurizer pressure control (manual = one heater slider and one spray slider)
  // Controls act on the indicated Tavg and pressure, which an instrument fault can bias.
  const tavg = loopTavg(rcs) + (fault(s, 'TAVG_HIGH') ? TAVG_FAULT_BIAS : 0);
  const pCtl = pzr.p + (fault(s, 'PZR_P_LOW') ? PZR_P_FAULT_BIAS : 0);
  s.pzrSetpoint = Number(inputs['PZR.PRESS.SP']);
  s.porvBlockClosed = !inputs['PZR.BLOCK'];
  const manualHeaterMW = (Number(inputs['PZR.HEATERS']) / 100) * (PZR_HEATER_PROP_MW + PZR_HEATER_BACKUP_MW);
  const pressMode = Number(inputs['PZR.PRESS.MODE']);
  s.pressureAuto = pressMode === MODE_AUTO;
  const pressOut = stepPressureCtl(
    s.pressureCtl,
    pressMode,
    pCtl,
    s.pzrSetpoint,
    {
      propFrac: Math.min(1, manualHeaterMW / PZR_HEATER_PROP_MW),
      backupOn: manualHeaterMW > PZR_HEATER_PROP_MW,
      sprayFrac: Number(inputs['PZR.SPRAY']) / 100,
    },
    dt,
  );
  const heatersAvailable = pzr.level > PZR_HEATER_CUTOFF_LEVEL;
  const heaterDemand =
    pressMode === MODE_AUTO
      ? pressOut.propFrac * PZR_HEATER_PROP_MW + (pressOut.backupOn ? PZR_HEATER_BACKUP_MW : 0)
      : manualHeaterMW;
  const heatersPowered = !fault(s, 'HEATERS_FAIL') && !fault(s, 'LOOP');
  const heaterMW = heatersAvailable && heatersPowered ? heaterDemand : 0;
  // Spray is driven by RCP head: available only with pumps turning.
  const sprayDrive = (rcs.pumpSpeed[0]! ** 2 + rcs.pumpSpeed[1]! ** 2) / 2;
  const sprayFrac = fault(s, 'SPRAY_STUCK') ? 1 : pressOut.sprayFrac;
  const spray = (sprayFrac * PZR_SPRAY_MAX + PZR_SPRAY_BYPASS) * sprayDrive;

  // --- One-shot faults (a random spurious turbine trip from a grid session)
  if (s.faults.TURBINE_TRIP) {
    s.faults.TURBINE_TRIP = false;
    tripTurbine(s.sec.turbine, 'Spurious trip', ctx.emit);
  }

  // --- Secondary plant controls and steam flows
  secondaryPreStep(
    s.sec,
    inputs,
    {
      tavg,
      reactorTripped: s.core.tripped,
      fwIsolated: s.esf.fwIsolated,
      afwStart: s.esf.siActive ? 'safety injection' : s.esf.fwIsolated ? 'feedwater isolation' : undefined,
      mfwFailed: fault(s, 'MFW_LOSS') || fault(s, 'LOOP'),
      afwFailed: fault(s, 'AFW_FAIL'),
      condenserLost: fault(s, 'LOOP') ? 'Loss of offsite power' : fault(s, 'CONDENSER_LOSS') ? 'Loss of condenser vacuum' : undefined,
      steamLeakK: fault(s, 'MSLB') ? MSLB_K : 0,
      loadSetpoint: autoDispatchSetpoint(s, inputs),
    },
    dt,
    ctx.emit,
  );

  // --- Rods: automatic Tavg control or manual, with the high-flux withdrawal block (C-2)
  let direction: number;
  let speed = ROD_SPEED_MANUAL;
  let select = Number(inputs['ROD.SELECT']);
  s.rodCtl.auto = Number(inputs['ROD.MODE']) === MODE_AUTO;
  if (s.rodCtl.auto) {
    const d = autoRodDemand(s.rodCtl, tavg, trefFor(turbineLoad(s.sec)), turbineLoad(s.sec));
    direction = d.direction;
    speed = d.speed;
    select = ROD_SELECT_CONTROL_SEQ;
  } else {
    s.rodCtl.moving = false;
    // The operator's speed setting (automatic control keeps its own, proportional to the Tavg error).
    const v = Number(inputs['ROD.MAN_SPEED']);
    if (Number.isFinite(v) && v > 0) speed = Math.min(ROD_SPEED_MAX, Math.max(ROD_SPEED_MIN, v));
    const out = Boolean(inputs['ROD.OUT']);
    const ins = Boolean(inputs['ROD.IN']);
    direction = out === ins ? 0 : out ? 1 : -1;
  }
  const rodStop = direction > 0 && powerRangePct(s.core.kinetics.n) > ROD_STOP_PR_PCT;
  notice(s, ctx, 'rodstop', rodStop, 'Rod withdrawal blocked: power range above 103 %');
  if (rodStop || s.core.tripped || fault(s, 'RODS_STUCK')) direction = 0;
  s.rodSpeed = direction * speed;

  // --- Core and RCS
  const q = stepCore(
    s.core,
    { select, direction, speed },
    {
      boronPpm: s.boron,
      modTemp: coreModTemp(rcs),
      flowFrac: coreFlowFrac(rcs),
      extraRodPcm: fault(s, 'ROD_DROP') ? DROPPED_ROD_PCM : 0,
    },
    dt,
  );
  s.coreHeat = q * RATED_THERMAL_MW;
  stepAxial(
    s.axial,
    { rodPos: s.core.rods.pos, boronPpm: s.boron, tIn: rcs.t[LP]!, tOut: rcs.t[CORE]!, fuelAvg: s.core.fuel.fuel, modAvg: coreModTemp(rcs) },
    s.core.kinetics.n,
    dt,
  );
  const dmLoops = stepRcs(
    rcs,
    {
      coreHeat: s.coreHeat,
      rhrFlow: rhr.flow,
      sgTsat: sgSaturationTemps(s.sec),
      sgUaFactor: sgCoverage(s.sec),
      injectionFlow: siFlow,
      injectionEnthalpy: hL(RWST_TEMP, pzr.p),
      pressure: pzr.p,
    },
    dt,
  );
  // --- Primary leaks: small-break LOCA to containment, ruptured tube into SG 1
  const lk = s.leaks;
  lk.loca = fault(s, 'SBLOCA') ? SBLOCA_K * Math.sqrt(Math.max(0, pzr.p - 0.1)) : 0;
  lk.sgtr = fault(s, 'SGTR') ? SGTR_K * Math.sqrt(Math.max(0, pzr.p - s.sec.sg[0]!.p)) : 0;
  lk.locaTotal += lk.loca * dt;
  lk.sgtrTotal += lk.sgtr * dt;
  secondaryPostStep(s.sec, rcs.sgHeat, dt, ctx.emit, lk.sgtr, hL(rcs.t[HL(0)]!, pzr.p));

  // --- CVCS: automatic level control and boron feed-and-bleed; SI adds borated water
  const chargingDemand = stepLevelCtl(s.levelCtl, MODE_AUTO, pzr.level, levelProgram(tavg), s.cvcs.letdown, 0, dt);
  const mass = rcsTotalMass(s);
  const dBoron = stepCvcs(
    s.cvcs,
    {
      chargingDemand,
      boronTarget: Number(inputs['CVCS.BORON.TARGET']),
      rcsBoron: s.boron,
      rcsMass: mass,
      pzrLevel: pzr.level,
    },
    dt,
    ctx.emit,
  );
  s.boron = Math.max(0, s.boron + dBoron + (dt * siFlow * (RWST_BORON_PPM - s.boron)) / mass);

  // --- Pressurizer mass/energy balance: the liquid-full loops surge their expansion into it
  const netIn = s.cvcs.charging - s.cvcs.letdown + siFlow - lk.loca - lk.sgtr - dmLoops / dt;
  stepPzr(
    pzr,
    {
      surge: netIn - spray,
      hInsurge: hL(rcs.t[HL(0)]!, pzr.p),
      spray,
      hSpray: hL(rcs.t[CL(0)]!, pzr.p),
      heaterMW,
      porvMode: s.porvBlockClosed ? 0 : fault(s, 'PORV_STUCK') ? 2 : Number(inputs['PZR.PORV']),
    },
    dt,
  );
  // Coolant hotter than saturation flashes and props pressure up (the loops cannot void in this model).
  const flashed = applyFlashingFloor(pzr, psat(Math.max(rcs.t[CORE]!, rcs.t[UP]!)) - 0.02);
  if (flashed > 0) removeHotEnergy(rcs, flashed / 1000, pzr.p);
  notice(s, ctx, 'subcool', tsat(pzr.p) - rcs.t[CORE]! < 0.5, 'Core exit at saturation: subcooling margin lost');

  // --- Protection and alarms
  stepRps(s, inputs, ctx);
  stepAnnunciator(s.ann, ALARMS, activeAlarms(s), Boolean(inputs['ALARM.ACK']), ctx.emit);
  stepScenario(s, dt, ctx);
  stepGrid(s, inputs, dt, ctx);
  stepInvM(s, dt);
  stepTutorial(s, dt, ctx);
  stepAdvisor(s, dt);
}
