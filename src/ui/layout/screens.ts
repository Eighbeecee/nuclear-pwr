/** Unit 1 control-room screens. */
import type { Screen } from './types';

export const SCREENS: Screen[] = [
  {
    id: 'overview',
    title: 'Overview',
    key: '1',
    panels: [
      { title: 'Plant', span: 3, widgets: [{ kind: 'mimic' }] },
      {
        title: 'Plant status',
        widgets: [
          { kind: 'value', tag: 'NI.PR.PCT', label: 'Reactor power', big: true, alarm: [-1, 103] },
          { kind: 'value', tag: 'GEN.MWE', label: 'Generator', big: true },
          { kind: 'value', tag: 'RCS.TAVG', warn: [285, 310] },
          { kind: 'value', tag: 'RCS.TREF' },
          { kind: 'value', tag: 'PZR.PRESS', warn: [15.1, 15.9], alarm: [13.4, 16.55] },
          { kind: 'value', tag: 'PZR.LEVEL', warn: [17, 70] },
          { kind: 'value', tag: 'RCS.BORON.PPM' },
          { kind: 'value', tag: 'CORE.SUBCOOLING', warn: [15, 999], alarm: [0, 999] },
        ],
      },
      {
        title: 'Reactor',
        widgets: [
          { kind: 'select', input: 'ROD.MODE' },
          { kind: 'value', tag: 'ROD.TAVG_ERROR', warn: [-1.7, 1.7] },
          { kind: 'slider', input: 'CVCS.BORON.TARGET', readback: 'RCS.BORON.PPM' },
          { kind: 'value', tag: 'CVCS.MU.MODE' },
          { kind: 'button', input: 'RPS.MANUAL_TRIP', style: 'danger' },
        ],
      },
      {
        title: 'Turbine',
        widgets: [
          { kind: 'value', tag: 'TURB.STATE' },
          { kind: 'slider', input: 'TURB.LOAD.SP', readback: 'GEN.MWE' },
          { kind: 'slider', input: 'TURB.LOAD.RATE' },
          { kind: 'value', tag: 'PLANT.EFFICIENCY' },
        ],
      },
    ],
  },
  {
    id: 'reactor',
    title: 'Reactor',
    key: '2',
    panels: [
      {
        title: 'Nuclear instruments',
        widgets: [
          { kind: 'bar', tag: 'NI.SR.CPS', log: true },
          { kind: 'bar', tag: 'NI.IR.AMPS', log: true },
          { kind: 'bar', tag: 'NI.PR.PCT', marks: [{ value: 25, label: 'PR low trip' }, { value: 109, label: 'PR high trip' }] },
          { kind: 'value', tag: 'NI.SUR.DPM', warn: [-1, 1], alarm: [-1, 3] },
          { kind: 'value', tag: 'NI.PERIOD.S' },
          { kind: 'value', tag: 'CORE.KEFF' },
        ],
      },
      {
        title: 'Rod control',
        widgets: [
          { kind: 'rods' },
          { kind: 'select', input: 'ROD.MODE' },
          { kind: 'value', tag: 'ROD.TAVG_ERROR', warn: [-1.7, 1.7] },
          { kind: 'value', tag: 'ROD.SPEED' },
          { kind: 'select', input: 'ROD.SELECT' },
          { kind: 'slider', input: 'ROD.MAN_SPEED' },
          { kind: 'button', input: 'ROD.OUT', label: '▲ Withdraw' },
          { kind: 'button', input: 'ROD.IN', label: '▼ Insert' },
        ],
      },
      {
        title: 'Startup aids',
        widgets: [
          { kind: 'invm' },
          { kind: 'value', tag: 'NI.INVM.PREDICT', label: '1/M predicted critical position' },
          { kind: 'value', tag: 'RX.ECP.COUNTER', label: 'Estimated critical position (counter)' },
          { kind: 'value', tag: 'RX.ECP.BANK_D', label: 'ECP as bank D position' },
          { kind: 'value', tag: 'RX.CRIT_BORON', label: 'Critical boron with rods where they are' },
        ],
      },
      {
        title: 'Reactivity',
        widgets: [
          { kind: 'reactivity' },
          { kind: 'value', tag: 'RX.MTC' },
          { kind: 'value', tag: 'RX.DTC' },
          { kind: 'value', tag: 'RX.XENON.REL' },
          { kind: 'value', tag: 'RX.IODINE.REL' },
        ],
      },
      {
        title: 'Axial power',
        widgets: [
          { kind: 'axialShape' },
          { kind: 'value', tag: 'CORE.FZ', warn: [0, 1.6], alarm: [0, 1.8] },
          { kind: 'note', text: 'ΔI is the ex-core detectors’ top-minus-bottom power, % of rated. Keep it within ±5 % of its target: inserting control bank D pushes power down the core; xenon builds where power fell. Outside ±12 % of the target, the overtemperature ΔT trip setpoint comes down.' },
        ],
      },
      {
        title: 'Boron',
        widgets: [
          { kind: 'value', tag: 'RCS.BORON.PPM', big: true },
          { kind: 'slider', input: 'CVCS.BORON.TARGET', readback: 'RCS.BORON.PPM' },
          { kind: 'value', tag: 'CVCS.MU.MODE' },
          { kind: 'value', tag: 'CVCS.MU.FLOW' },
          { kind: 'note', text: 'The plant dilutes (about 2.5 ppm/min) or borates (about 15 ppm/min) toward the target.' },
        ],
      },
      {
        title: 'Core heat',
        widgets: [
          { kind: 'value', tag: 'CORE.POWER.THERMAL.MW' },
          { kind: 'value', tag: 'CORE.DECAY_HEAT.MW' },
          { kind: 'value', tag: 'CORE.FUEL.TAVG' },
          { kind: 'value', tag: 'CORE.FUEL.TCL', warn: [0, 2200], alarm: [0, 2600] },
          { kind: 'value', tag: 'CORE.CLAD.T', warn: [0, 345] },
          { kind: 'value', tag: 'CORE.SUBCOOLING', warn: [15, 999], alarm: [0, 999] },
        ],
      },
      {
        title: 'Power',
        widgets: [
          {
            kind: 'trend',
            title: 'Power',
            unit: '%',
            min: 0,
            max: 110,
            pens: [{ tag: 'NI.PR.PCT' }, { tag: 'CORE.POWER.THERMAL.PCT' }, { tag: 'GEN.MWE', label: 'Generator (÷10)', scale: 0.1 }],
          },
        ],
      },
    ],
  },
  {
    id: 'primary',
    title: 'Primary',
    key: '3',
    panels: [
      {
        title: 'Reactor coolant',
        widgets: [
          { kind: 'value', tag: 'RCS.TAVG', big: true },
          { kind: 'value', tag: 'RCS.TREF' },
          { kind: 'value', tag: 'RCS.L1.THOT' },
          { kind: 'value', tag: 'RCS.L1.TCOLD' },
          { kind: 'value', tag: 'RCS.L2.THOT' },
          { kind: 'value', tag: 'RCS.L2.TCOLD' },
          { kind: 'value', tag: 'CORE.TOUT', warn: [0, 330] },
          { kind: 'value', tag: 'CORE.SUBCOOLING', warn: [15, 999], alarm: [0, 999] },
          { kind: 'value', tag: 'RCS.FLOW.PCT', warn: [90, 200] },
        ],
      },
      {
        title: 'Reactor coolant pumps',
        widgets: [
          { kind: 'switch', input: 'RCP.1.RUN' },
          { kind: 'bar', tag: 'RCP.1.SPEED' },
          { kind: 'switch', input: 'RCP.2.RUN' },
          { kind: 'bar', tag: 'RCP.2.SPEED' },
          { kind: 'note', text: 'Pumps need at least 2.2 MPa to start.' },
        ],
      },
      {
        title: 'Pressurizer',
        widgets: [
          { kind: 'bar', tag: 'PZR.PRESS', min: 12, max: 17.5, marks: [{ input: 'PZR.PRESS.SP', label: 'Setpoint' }, { value: 13.4, label: 'Low trip' }, { value: 16.55, label: 'High trip' }] },
          { kind: 'bar', tag: 'PZR.LEVEL', marks: [{ tag: 'PZR.LEVEL.SP', label: 'Programme' }] },
          { kind: 'value', tag: 'PZR.HEATERS.MW' },
          { kind: 'value', tag: 'PZR.SPRAY.FLOW' },
          { kind: 'value', tag: 'PZR.SURGE.FLOW' },
          { kind: 'lamp', tag: 'PZR.PORV.OPEN', on: 'PORV open', off: 'PORVs shut', bad: true },
          { kind: 'lamp', tag: 'PZR.SAFETY.OPEN', on: 'Safety valve open', off: 'Safety valves shut', bad: true },
        ],
      },
      {
        title: 'Pressure control',
        widgets: [
          { kind: 'select', input: 'PZR.PRESS.MODE' },
          { kind: 'slider', input: 'PZR.PRESS.SP', readback: 'PZR.PRESS' },
          { kind: 'slider', input: 'PZR.HEATERS' },
          { kind: 'slider', input: 'PZR.SPRAY' },
          { kind: 'select', input: 'PZR.PORV' },
          { kind: 'switch', input: 'PZR.BLOCK' },
        ],
      },
      {
        title: 'Inventory and cooling',
        widgets: [
          { kind: 'value', tag: 'CVCS.CHG.FLOW' },
          { kind: 'value', tag: 'CVCS.LD.FLOW' },
          { kind: 'value', tag: 'RCS.MASS' },
          { kind: 'switch', input: 'RHR.RUN' },
          { kind: 'value', tag: 'RHR.HEAT' },
        ],
      },
      {
        title: 'Pressurizer trend',
        widgets: [
          { kind: 'trend', title: 'Pressure', unit: 'MPa', pens: [{ tag: 'PZR.PRESS' }], height: 120 },
          { kind: 'trend', title: 'Level', unit: '%', min: 0, max: 100, pens: [{ tag: 'PZR.LEVEL' }, { tag: 'PZR.LEVEL.SP' }], height: 120 },
        ],
      },
    ],
  },
  {
    id: 'secondary',
    title: 'Secondary',
    key: '4',
    panels: [
      ...[1, 2].map((n) => ({
        title: `Steam generator ${n}`,
        widgets: [
          { kind: 'bar', tag: `SG.${n}.NR`, marks: [{ value: 50, label: 'Setpoint' }, { value: 15, label: 'Low-low' }, { value: 85, label: 'High-high' }] },
          { kind: 'value', tag: `SG.${n}.PRESS` },
          { kind: 'value', tag: `SG.${n}.STEAM` },
          { kind: 'value', tag: `SG.${n}.FEED` },
          { kind: 'value', tag: `SG.${n}.AFW` },
          { kind: 'value', tag: `SG.${n}.TUBES`, warn: [99, 101] },
          { kind: 'lamp', tag: `SG.${n}.SAFETY`, on: 'Safety valve open', off: 'Safety valves shut', bad: true },
        ],
      })) as Screen['panels'],
      {
        title: 'Turbine-generator',
        widgets: [
          { kind: 'value', tag: 'GEN.MWE', big: true },
          { kind: 'value', tag: 'TURB.STATE' },
          { kind: 'value', tag: 'TURB.SPEED' },
          { kind: 'value', tag: 'TURB.GV' },
          { kind: 'value', tag: 'TURB.LOAD.REF' },
          { kind: 'button', input: 'TURB.LATCH', label: 'Latch / roll', style: 'primary' },
          { kind: 'button', input: 'TURB.SYNC', label: 'Synchronise', style: 'primary' },
          { kind: 'button', input: 'TURB.TRIP', label: 'Turbine trip', style: 'danger' },
          { kind: 'slider', input: 'TURB.LOAD.SP', readback: 'GEN.MWE' },
          { kind: 'slider', input: 'TURB.LOAD.RATE' },
        ],
      },
      {
        title: 'Steam',
        widgets: [
          { kind: 'value', tag: 'STEAM.HEADER.PRESS' },
          { kind: 'select', input: 'DUMP.MODE' },
          { kind: 'value', tag: 'DUMP.CTL' },
          { kind: 'slider', input: 'DUMP.PSP', readback: 'STEAM.HEADER.PRESS' },
          { kind: 'value', tag: 'DUMP.FLOW' },
          { kind: 'lamp', tag: 'DUMP.ARMED', on: 'Dumps armed', off: 'Dumps not armed' },
          { kind: 'switch', input: 'MSIV.OPEN' },
        ],
      },
      {
        title: 'Feedwater',
        widgets: [
          { kind: 'switch', input: 'MFW.RUN' },
          { kind: 'value', tag: 'FW.TEMP' },
          { kind: 'lamp', tag: 'FW.ISOLATED', on: 'Feedwater isolated', off: 'Feedwater available', bad: true },
          { kind: 'select', input: 'AFW.MODE' },
          { kind: 'lamp', tag: 'AFW.RUNNING', on: 'AFW running', off: 'AFW stopped' },
          { kind: 'bar', tag: 'CST.LEVEL' },
        ],
      },
      {
        title: 'Secondary trend',
        span: 2,
        widgets: [
          { kind: 'trend', title: 'SG levels', unit: '%', min: 0, max: 100, pens: [{ tag: 'SG.1.NR' }, { tag: 'SG.2.NR' }], height: 120 },
          { kind: 'trend', title: 'Steam and feed', unit: 'kg/s', pens: [{ tag: 'SG.1.STEAM' }, { tag: 'SG.1.FEED' }, { tag: 'DUMP.FLOW' }], height: 120 },
        ],
      },
    ],
  },
  {
    id: 'protection',
    title: 'Protection',
    key: '5',
    panels: [
      {
        title: 'Reactor trip',
        widgets: [
          { kind: 'trips' },
          { kind: 'button', input: 'RPS.MANUAL_TRIP', style: 'danger' },
          { kind: 'button', input: 'RPS.RESET', style: 'primary' },
        ],
      },
      { title: 'Permissives', widgets: [{ kind: 'permissives' }] },
      {
        title: 'ΔT protection',
        widgets: [
          { kind: 'bar', tag: 'RPS.DT.PCT', marks: [{ tag: 'RPS.OTDT.SP', label: 'OTΔT' }, { tag: 'RPS.OPDT.SP', label: 'OPΔT' }] },
          { kind: 'value', tag: 'RPS.OTDT.SP' },
          { kind: 'value', tag: 'RPS.OPDT.SP' },
          { kind: 'note', text: 'Overtemperature ΔT falls with high Tavg and low pressure; overpower ΔT falls with high Tavg.' },
        ],
      },
      {
        title: 'Safety injection',
        widgets: [
          { kind: 'lamp', tag: 'ESF.SI.ACTIVE', on: 'SI ACTUATED', off: 'SI not actuated', bad: true },
          { kind: 'value', tag: 'ESF.SI.FLOW' },
          { kind: 'lamp', tag: 'ESF.SI.BLOCKED', on: 'Low-pressure SI blocked', off: 'Low-pressure SI armed' },
          { kind: 'switch', input: 'ESF.SI.BLOCK' },
          { kind: 'button', input: 'ESF.SI.MANUAL', label: 'Manual SI', style: 'danger' },
          { kind: 'button', input: 'ESF.SI.RESET', label: 'SI reset', style: 'primary' },
        ],
      },
    ],
  },
  {
    id: 'trends',
    title: 'Trends',
    key: '6',
    panels: [
      {
        title: 'Power',
        widgets: [{ kind: 'trend', title: 'Power', unit: '%', min: 0, max: 110, pens: [{ tag: 'NI.PR.PCT' }, { tag: 'CORE.POWER.THERMAL.PCT' }, { tag: 'GEN.MWE', label: 'Generator (÷10)', scale: 0.1 }] }],
      },
      {
        title: 'Coolant temperatures',
        widgets: [{ kind: 'trend', title: 'Temperatures', unit: '°C', pens: [{ tag: 'RCS.TAVG' }, { tag: 'RCS.TREF' }, { tag: 'RCS.L1.THOT' }, { tag: 'RCS.L1.TCOLD' }] }],
      },
      {
        title: 'Pressurizer',
        widgets: [{ kind: 'trend', title: 'Pressure', unit: 'MPa', pens: [{ tag: 'PZR.PRESS' }] }],
      },
      {
        title: 'Levels',
        widgets: [{ kind: 'trend', title: 'Levels', unit: '%', min: 0, max: 100, pens: [{ tag: 'PZR.LEVEL' }, { tag: 'SG.1.NR' }, { tag: 'SG.2.NR' }] }],
      },
      {
        title: 'Reactivity',
        widgets: [{ kind: 'trend', title: 'Reactivity', unit: 'pcm', pens: [{ tag: 'RX.RHO.XENON' }, { tag: 'RX.RHO.RODS' }, { tag: 'RX.RHO.DOPPLER' }, { tag: 'RX.RHO.MOD' }] }],
      },
      {
        title: 'Axial',
        widgets: [{ kind: 'trend', title: 'Axial flux difference', unit: '%', min: -30, max: 30, pens: [{ tag: 'NI.AFD' }, { tag: 'NI.AFD.TARGET' }] }],
      },
      {
        title: 'Startup',
        widgets: [{ kind: 'trend', title: 'Source range', unit: 'cps', log: true, min: 0.1, max: 1e6, pens: [{ tag: 'NI.SR.CPS' }] }],
      },
    ],
  },
  {
    id: 'scenarios',
    title: 'Learn & scenarios',
    key: '7',
    panels: [
      { title: 'Tutorials', widgets: [{ kind: 'tutorials' }] },
      { title: 'Current scenario', widgets: [{ kind: 'scenario' }] },
      { title: 'Scenario library', span: 2, widgets: [{ kind: 'scenarioList' }] },
      { title: 'Fault injection (sandbox)', widgets: [{ kind: 'faults' }] },
    ],
  },
  {
    id: 'grid',
    title: 'Grid',
    key: '8',
    panels: [
      { title: 'Grid session', widgets: [{ kind: 'gridSession' }] },
      {
        title: 'Dispatch',
        widgets: [
          { kind: 'value', tag: 'GRID.TARGET', big: true },
          { kind: 'value', tag: 'GEN.MWE', label: 'Generator output', big: true },
          { kind: 'value', tag: 'GRID.DEVIATION', warn: [-20, 20], alarm: [-60, 60] },
          { kind: 'value', tag: 'GRID.NEXT.TARGET' },
          { kind: 'value', tag: 'GRID.NEXT.IN' },
          { kind: 'value', tag: 'GRID.PRICE' },
          { kind: 'switch', input: 'GRID.AUTO_DISPATCH' },
          { kind: 'slider', input: 'TURB.LOAD.SP', readback: 'GEN.MWE' },
          { kind: 'slider', input: 'TURB.LOAD.RATE' },
        ],
      },
      { title: 'Forecast', span: 2, widgets: [{ kind: 'gridForecast' }] },
      { title: 'Score', widgets: [{ kind: 'gridScore' }] },
    ],
  },
];
