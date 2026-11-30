/** Builds exactly steady plant states for each sandbox starting condition. */
import { initAnnunciator } from '../../control/annunciator';
import { levelProgram, MODE_AUTO, MODE_MAN, outputForProp } from '../../control/pzrControl';
import type { InitialCondition, InputValues } from '../../engine/types';
import { initCore } from '../core/core';
import { decayHeatAfterShutdown, equilibriumDecayHeat, totalDecayHeat } from '../core/decayHeat';
import { IC_SPECS } from '../initialConditions';
import {
  DECAY_HEAT_FRACTION,
  PZR_HEATER_BACKUP_MW,
  PZR_HEATER_PROP_MW,
  PZR_SPRAY_BYPASS,
  RATED_THERMAL_MW,
} from '../params';
import { initCvcs } from '../primary/cvcs';
import { initPzr, pzrHeatLoss } from '../primary/pressurizer';
import { CL, CORE, coreFlowFrac, coreModTemp, loopTavg, LP, steadyRcs } from '../primary/rcs';
import { initAxial } from '../core/axial';
import { initSecondary, trefFor, turbineLoad } from '../secondary/secondary';
import { hL, satP } from '../water/water';
import { newInvM } from './aids';
import { newAdvisor } from './advisor';
import { activeAlarms, ALARMS } from './alarms';
import type { Unit1State } from './state';

export interface PlantInit {
  state: Unit1State;
  inputs: Partial<InputValues>;
}

const cache = new Map<InitialCondition, PlantInit>();

export function plantInit(ic: InitialCondition): PlantInit {
  let pi = cache.get(ic);
  if (!pi) {
    pi = buildInit(ic);
    cache.set(ic, pi);
  }
  return pi;
}

function buildInit(ic: InitialCondition): PlantInit {
  const spec = IC_SPECS[ic];
  // Heat to coolant: fission (at power) plus decay heat.
  const decay =
    spec.core.history.kind === 'equilibrium'
      ? totalDecayHeat(equilibriumDecayHeat(spec.core.history.power))
      : totalDecayHeat(decayHeatAfterShutdown(1, spec.core.history.daysSince * 86400));
  const n = typeof spec.core.n === 'number' ? spec.core.n : 0;
  const coreHeat = ((1 - DECAY_HEAT_FRACTION) * n + decay) * RATED_THERMAL_MW;

  // At power, Tavg must sit on the Tref programme, which follows turbine load. Turbine load
  // depends weakly on Tavg (through steam pressure), so iterate to a consistent point.
  const steamSink = spec.sink === 'rhr' ? 'none' : spec.power > 0 ? 'turbine' : 'dumps';
  let temp = spec.temp;
  let rcsSteady = steadyRcs({ coreHeat, sink: spec.sink, temp, pumpsRunning: true, pressure: spec.pressure });
  let sec = initSecondary({ sgTsat: rcsSteady.sgTsat, sgHeat: rcsSteady.sgHeat, steamSink });
  for (let k = 0; k < 8 && steamSink === 'turbine'; k++) {
    temp = trefFor(turbineLoad(sec.state));
    rcsSteady = steadyRcs({ coreHeat, sink: spec.sink, temp, pumpsRunning: true, pressure: spec.pressure });
    sec = initSecondary({ sgTsat: rcsSteady.sgTsat, sgHeat: rcsSteady.sgHeat, steamSink });
  }
  const rcs = rcsSteady.rcs;
  const ci = initCore({ ...spec.core, modTemp: coreModTemp(rcs), flowFrac: coreFlowFrac(rcs) });

  // Pressurizer heaters balance ambient losses and the spray bypass.
  const pzr = initPzr(spec.pressure, levelProgram(loopTavg(rcs)));
  const heaterMW = pzrHeatLoss(pzr.t) + (PZR_SPRAY_BYPASS * (satP(pzr.p).hf - hL(rcs.t[CL(0)]!, pzr.p))) / 1000;
  const propFrac = Math.min(1, heaterMW / PZR_HEATER_PROP_MW);
  pzr.heaterMW = heaterMW;
  pzr.spray = PZR_SPRAY_BYPASS;

  const rhrFlow = rcsSteady.rhrFlow;

  const axial = initAxial(
    { rodPos: ci.core.rods.pos, boronPpm: ci.boronPpm, tIn: rcs.t[LP]!, tOut: rcs.t[CORE]!, fuelAvg: ci.core.fuel.fuel, modAvg: coreModTemp(rcs) },
    spec.core.history.kind === 'equilibrium' ? { kind: 'equilibrium', power: Math.max(spec.core.history.power, 1e-6) } : { kind: 'shutdown' },
  );

  const state: Unit1State = {
    core: ci.core,
    axial,
    rcs,
    pzr,
    cvcs: initCvcs(),
    sec: sec.state,
    pressureCtl: { integral: outputForProp(propFrac), backupOn: false, output: outputForProp(propFrac) },
    levelCtl: { integral: 0 },
    rodCtl: { moving: false, auto: spec.power > 0 },
    rps: { firstOut: '', active: [], prevReset: false, lowSetpointsBlocked: spec.power > 0.1 },
    esf: {
      siActive: false,
      siCause: '',
      siBlocked: spec.pressure < 13.8,
      fwiLowTavg: false,
      fwIsolated: false,
      siFlow: 0,
      prevSiManual: false,
      prevSiReset: false,
    },
    rhr: { inService: spec.sink === 'rhr', target: rcs.t[LP]!, integral: rhrFlow, flow: rhrFlow },
    ann: { windows: {}, prevAck: false },
    boron: ci.boronPpm,
    pzrSetpoint: spec.pressure,
    coreHeat,
    rodSpeed: 0,
    notices: {},
    faults: {},
    leaks: { loca: 0, locaTotal: 0, sgtr: 0, sgtrTotal: 0 },
    porvBlockClosed: false,
    scenario: null,
    grid: null,
    pressureAuto: true,
    tutorial: null,
    invm: newInvM(),
    advisor: newAdvisor(),
  };
  // Alarms that are already in at the start are shown as acknowledged.
  state.ann = initAnnunciator(ALARMS, activeAlarms(state));

  const inputs: Partial<InputValues> = {
    'ROD.MODE': spec.power > 0 ? MODE_AUTO : MODE_MAN,
    'CVCS.BORON.TARGET': ci.boronPpm,
    'PZR.PRESS.SP': spec.pressure,
    'PZR.HEATERS': (heaterMW / (PZR_HEATER_PROP_MW + PZR_HEATER_BACKUP_MW)) * 100,
    'RHR.RUN': spec.sink === 'rhr',
    // Cold shutdown is below P-11 with SI blocked, as it would be in a real plant.
    'ESF.SI.BLOCK': spec.pressure < 13.8,
    ...sec.inputs,
  };
  return { state, inputs };
}
