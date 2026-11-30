/**
 * Unit 1 plant constants. All tuning lives here.
 *
 * Conventions:
 * - Reactivity in pcm (1 pcm = 1e-5 Δk/k) at module boundaries; kinetics uses Δk/k.
 * - Temperatures in °C (Doppler converts to K internally).
 * - Neutron population `n` is normalised so n = 1 is 100 % rated fission power.
 * - Rod positions in steps withdrawn, 0 (fully inserted) to 228 (fully withdrawn).
 */

export const RATED_THERMAL_MW = 3000;

// ---------------------------------------------------------------- Kinetics
/** Delayed-neutron data (U-235 thermal, Keepin), scaled to BETA_EFF. */
export const BETA_EFF = 0.0065;
export const DELAYED_FRACTIONS = [0.033, 0.219, 0.196, 0.395, 0.115, 0.042] as const;
export const DELAYED_LAMBDA = [0.0124, 0.0305, 0.111, 0.301, 1.14, 3.01] as const; // 1/s
export const BETA_I = DELAYED_FRACTIONS.map((f) => f * BETA_EFF);
/** Prompt neutron generation time, s. */
export const LAMBDA_PROMPT = 2e-5;
/**
 * Intrinsic + startup source strength, in units of n per second. Chosen so a
 * shutdown core at about -5000 pcm reads about 100 cps on the source range.
 */
export const NEUTRON_SOURCE = 2.5e-6;
/** Kinetics sub-step, s (implicit Euler; stable, accurate for periods ≫ this). */
export const KINETICS_SUBSTEP = 0.005;

// ---------------------------------------------------------------- Reactivity budget (pcm)
/**
 * Core excess reactivity with all rods out, no boron, no xenon or samarium,
 * at the reference (hot zero power) temperatures.
 */
export const CORE_EXCESS_PCM = 16000;
/** Soluble boron worth, pcm per ppm. */
export const BORON_WORTH_PCM_PER_PPM = -10;

/** Reference temperatures for the feedback model (hot zero power). */
export const T_REF_MOD = 291.7; // °C
export const T_REF_FUEL = 291.7; // °C

/** Doppler: ρ = DOPPLER_COEFF × (√T_fuel[K] − √T_ref[K]). About −2.5 pcm/K at 650 °C. */
export const DOPPLER_COEFF = -150; // pcm / √K

/**
 * Moderator temperature coefficient MTC(T, B) = (MTC_BASE + MTC_PER_PPM·B) · f(T),
 * where f(T_ref) = 1 and f falls linearly to MTC_COLD_FACTOR at 20 °C. Hot MTC
 * runs from −45 pcm/K at 0 ppm to about −22 pcm/K at 1500 ppm, and becomes
 * positive above 3000 ppm.
 */
export const MTC_BASE = -45; // pcm/K at 0 ppm, T_ref
export const MTC_PER_PPM = 0.015; // pcm/K per ppm
export const MTC_COLD_FACTOR = 0.2;

/** Equilibrium xenon worth at 100 % power, pcm (positive magnitude). */
export const XENON_EQ100_PCM = 2700;
/** Equilibrium samarium worth during power operation, pcm (positive magnitude). */
export const SAMARIUM_EQ_PCM = 700;

// ---------------------------------------------------------------- Fission products
export const GAMMA_I = 0.0639;
export const GAMMA_XE = 0.00237;
export const LAMBDA_I = 2.87e-5; // 1/s (6.7 h)
export const LAMBDA_XE = 2.09e-5; // 1/s (9.2 h)
/** Xe-135 burnout rate at 100 % flux: σ_a φ, 1/s. */
export const XE_BURNOUT_100 = 7.95e-5;
export const GAMMA_PM = 0.0113;
export const LAMBDA_PM = 3.63e-6; // 1/s (53 h)
/** Sm-149 burnout rate at 100 % flux, 1/s. */
export const SM_BURNOUT_100 = 1.23e-6;

// ---------------------------------------------------------------- Decay heat
/**
 * Exponential fit to Way–Wigner decay heat after about 1 year of operation
 * (within ±3 % from 1 s to 30 days). Amplitudes are fractions of the
 * pre-shutdown fission power.
 */
export const DECAY_HEAT_AMPLITUDE = [
  0.01095, 0.01814, 0.01218, 0.007911, 0.004835, 0.003278, 0.001738, 0.001533,
] as const;
export const DECAY_HEAT_LAMBDA = [1.0, 0.1, 0.01, 1e-3, 1e-4, 1e-5, 1e-6, 1e-7] as const;
/** Share of fission energy released later as decay heat (about 6 %). */
export const DECAY_HEAT_FRACTION = DECAY_HEAT_AMPLITUDE.reduce((a, b) => a + b, 0);

// ---------------------------------------------------------------- Fuel heat transfer
/** Thermal resistances in K per unit (normalised) power. */
export const R_FUEL_TO_CLAD = 318; // gives a fuel average of about 650 °C at 100 %
export const R_CLAD_TO_COOLANT = 25; // film, at rated flow
/** Heat capacities in (normalised power · s) per K: gives τ_fuel ≈ 5 s and τ_clad ≈ 0.5 s. */
export const C_FUEL = 5 / R_FUEL_TO_CLAD;
export const C_CLAD = 0.5 / R_CLAD_TO_COOLANT;
/** Peak-to-average ratio for an estimated fuel centreline temperature. */
export const FUEL_CENTRELINE_FACTOR = 2.0;

// ---------------------------------------------------------------- Coolant (M1 test harness)
/** Core coolant temperature rise at 100 % power and rated flow, K. */
export const CORE_DT_RATED = 33;
/** Programmed Tavg: hot zero power to full power, °C. */
export const TAVG_HZP = 291.7;
export const TAVG_HFP = 307.0;
export const T_COLD_SHUTDOWN = 60;

// ---------------------------------------------------------------- Rods
export const ROD_STEPS = 228;
/** Steps a bank still has to travel when the next bank starts moving (100-step overlap). */
export const BANK_OVERLAP_START = 128;
export interface BankDef {
  id: string;
  label: string;
  worthPcm: number;
  kind: 'shutdown' | 'control';
}
export const BANKS: readonly BankDef[] = [
  { id: 'SA', label: 'Shutdown A', worthPcm: 1500, kind: 'shutdown' },
  { id: 'SB', label: 'Shutdown B', worthPcm: 1500, kind: 'shutdown' },
  { id: 'CA', label: 'Control A', worthPcm: 800, kind: 'control' },
  { id: 'CB', label: 'Control B', worthPcm: 1100, kind: 'control' },
  { id: 'CC', label: 'Control C', worthPcm: 1100, kind: 'control' },
  { id: 'CD', label: 'Control D', worthPcm: 1000, kind: 'control' },
];
export const CONTROL_BANK_IDX = [2, 3, 4, 5] as const;
/** Maximum value of the control-bank overlap counter (all control banks fully out). */
export const OVERLAP_COUNTER_MAX = 3 * BANK_OVERLAP_START + ROD_STEPS; // 612
/** Rod speed limits, steps per minute. */
export const ROD_SPEED_MIN = 8;
export const ROD_SPEED_MAX = 72;
/** Time for a fully withdrawn rod to fall to the bottom after a trip, s. */
export const ROD_DROP_TIME = 2.0;

// ---------------------------------------------------------------- Instruments
/** Source range counts per second per unit n. */
export const SR_CPS_PER_N = 1e11;
export const SR_MAX_CPS = 1e6;
export const SR_MIN_CPS = 0.1;
/** Intermediate range amps per unit n. */
export const IR_AMPS_PER_N = 1e-3;
export const IR_MIN_AMPS = 1e-11;
export const IR_MAX_AMPS = 1e-3;
/** Startup-rate meter filter time constant, s. */
export const SUR_FILTER_TAU = 2.0;

// ================================================================ M2: primary system
// ---------------------------------------------------------------- RCS loops
export const N_LOOPS = 2;
/** Rated mass flow per loop, kg/s (2 loops ≈ 3000 MWt at a 33 K core ΔT). */
export const LOOP_FLOW_RATED = 8300;
/** With one pump stopped, the running loop's flow rises (lower system resistance). */
export const SINGLE_PUMP_FLOW_FACTOR = 1.15;
/** Natural-circulation flow fraction per loop = NC_COEFF · (core heat fraction)^(1/3). */
export const NC_COEFF = 0.15;
/** Node volumes, m³. */
export const V_LOWER_PLENUM = 40;
export const V_CORE = 25;
export const V_UPPER_PLENUM = 35;
export const V_HOT_LEG = 5;
export const V_SG_PRIMARY = 30;
export const V_COLD_LEG = 10;
/** Structural metal heat capacity in contact with the coolant, MJ/K, spread by volume. */
export const RCS_METAL_HEAT_CAPACITY = 700;
/** Nominal RCS operating pressure, MPa. */
export const RCS_P_NOMINAL = 15.51;

// ---------------------------------------------------------------- Reactor coolant pumps
/** Pump heat added to the coolant per pump at full speed, MW. */
export const RCP_HEAT_MW = 6;
/** Coastdown: speed ω follows 1/(1 + t/τ) after a trip. */
export const RCP_COASTDOWN_TAU = 12;
/** Start-up time constant, s. */
export const RCP_START_TAU = 5;
/** Minimum RCS pressure to start an RCP (seal / NPSH limit), MPa. */
export const RCP_MIN_START_PRESSURE = 2.2;

// ---------------------------------------------------------------- Steam generators: tube bundle
/** Overall conductance per SG with the tube bundle covered, MW/K (NTU ≈ 1.93 at rated flow). */
export const SG_UA = 87;

// ---------------------------------------------------------------- Residual heat removal (simplified)
/** RHR heat exchanger conductance at 100 % flow, MW/K. */
export const RHR_UA = 1.5;
/** Component cooling water temperature, °C. */
export const RHR_SINK_TEMP = 35;
/** RHR is interlocked off above this RCS pressure, MPa. */
export const RHR_MAX_PRESSURE = 3.1;
/** RHR cannot be placed in service above this RCS temperature, °C. */
export const RHR_MAX_TEMP = 180;

// ---------------------------------------------------------------- Pressurizer
export const PZR_VOLUME = 45; // m³
/** Programmed level: LEVEL_NOLOAD at Tavg ≤ TAVG_HZP rising to LEVEL_FULL at TAVG_HFP, %. */
export const PZR_LEVEL_NOLOAD = 25;
export const PZR_LEVEL_FULL = 55;
export const PZR_HEATER_PROP_MW = 0.5;
export const PZR_HEATER_BACKUP_MW = 1.3;
/** Heaters are cut off below this level to protect them, %. */
export const PZR_HEATER_CUTOFF_LEVEL = 17;
/** Maximum spray flow with both RCPs at speed, kg/s. */
export const PZR_SPRAY_MAX = 25;
/** Continuous spray bypass flow (keeps spray lines warm) with RCPs running, kg/s. */
export const PZR_SPRAY_BYPASS = 0.5;
/** Ambient heat loss at normal operating temperature, MW. */
export const PZR_HEAT_LOSS_MW = 0.15;
/** Insurge water stratifies at the bottom and mixes into the bulk with this time constant, s. */
export const PZR_INSURGE_MIX_TAU = 900;
/** PORV relief capacity (both valves) at 16 MPa, kg/s; auto open/close pressures, MPa. */
export const PORV_CAPACITY = 50;
export const PORV_OPEN_P = 16.2;
export const PORV_CLOSE_P = 16.0;
/** Code safety valves: lift/reseat pressures, MPa, and total capacity at lift, kg/s. */
export const SAFETY_OPEN_P = 17.2;
export const SAFETY_CLOSE_P = 16.9;
export const SAFETY_CAPACITY = 150;

// ---------------------------------------------------------------- CVCS
export const LETDOWN_FLOW = 4.5; // kg/s
export const CHARGING_MAX = 15; // kg/s
export const BORIC_ACID_PPM = 7000;
/** Maximum boron feed-and-bleed (makeup) flow, kg/s: about 2.5 ppm/min dilution, 15 ppm/min boration. */
export const MAKEUP_RATE_MAX = 8;

// ================================================================ M3: secondary plant
// ---------------------------------------------------------------- Steam generator secondary
/** Secondary-side volume per SG, m³. */
export const SG_VOLUME = 300;
/** Liquid + riser-void volume at 50 % narrow-range level, m³. */
export const SG_LEVEL_REF_VOLUME = 140;
/** Volume spanned by the 0–100 % narrow-range level, m³. */
export const SG_NR_SPAN = 70;
/** Riser void volume at full heat load (1500 MW per SG) and 6.8 MPa, m³; this drives shrink and swell. */
export const SG_VOID_FULL = 20;
export const SG_VOID_TAU = 4; // s
/** Tube bundle starts to uncover below this liquid volume and is bare at SG_TUBES_BARE, m³. */
export const SG_TUBES_COVERED = 55;
export const SG_TUBES_BARE = 8;
/** Programmed narrow-range level, %. */
export const SG_LEVEL_SETPOINT = 50;
/** Atmospheric relief valve (per SG): auto setpoint, full-open band, capacity at setpoint. */
export const ARV_SETPOINT = 7.85; // MPa
export const ARV_BAND = 0.3; // MPa
export const ARV_CAPACITY = 85; // kg/s
/** SG code safety valves (per SG). */
export const SG_SAFETY_OPEN_P = 8.2;
export const SG_SAFETY_CLOSE_P = 7.9;
export const SG_SAFETY_CAPACITY = 500; // kg/s per SG at lift

// ---------------------------------------------------------------- Steam lines and header
/** SG → header flow coefficient: W = K·√(ρ_g·ΔP) with ΔP in MPa (about 0.17 MPa drop at full flow). */
export const STEAM_LINE_K = 340;
/** MSIV stroke time, s. */
export const MSIV_STROKE = 5;

// ---------------------------------------------------------------- Turbine-generator
/** Turbine steam flow at rated load and reference throttle pressure, kg/s (both SGs). */
export const TURBINE_RATED_FLOW = 1675;
/** Governor valve capacity (wide open, reference pressure), kg/s: 10 % margin above rated flow. */
export const TURBINE_VALVE_CAPACITY = 1.1 * 1675;
export const TURBINE_REF_PRESSURE = 6.6; // MPa
/** Effective enthalpy drop to electrical output at reference pressure, kJ/kg (≈ 1000 MWe at rated flow). */
export const TURBINE_DH_EFF = 600;
export const GENERATOR_RATED_MWE = 1000;
export const TURBINE_RATED_RPM = 1800;
export const TURBINE_OVERSPEED_RPM = 1980;
/** Inertia constant (s) on GENERATOR_MVA base. */
export const TURBINE_INERTIA_H = 4;
export const GENERATOR_MVA = 1100;
/** Windage and friction loss at rated speed, MW. */
export const TURBINE_LOSS_MW = 10;
/** Speed-up rate when rolling, rpm/min. */
export const TURBINE_ACCEL_RPM_PER_MIN = 300;
/** Generator breaker may close within this speed window, rpm. */
export const SYNC_WINDOW_RPM = 5;
/** Initial load picked up on synchronising, MWe. */
export const SYNC_MIN_LOAD = 30;

// ---------------------------------------------------------------- Steam dumps (to condenser)
/** Total steam dump capacity at reference pressure, kg/s (40 % of rated steam). */
export const DUMP_CAPACITY = 0.4 * 1675;
/** Tavg mode: deadband and proportional band above Tref, K. */
export const DUMP_TAVG_DEADBAND = 1.7;
export const DUMP_TAVG_BAND = 8;
/** Tavg mode arms on a load drop larger than this fraction of rated within the lag window. */
export const DUMP_ARM_LOAD_DROP = 0.1;
export const DUMP_ARM_LAG_TAU = 120; // s

// ---------------------------------------------------------------- Feedwater
/** Maximum flow per feedwater regulating valve, kg/s. */
export const FRV_MAX_FLOW = 1050;
/** Main feedwater pump capacity each, kg/s (one pump carries about 65 % power). */
export const MFP_CAPACITY = 1090;
/** Feedwater temperature: from FW_TEMP_MIN at no turbine load to FW_TEMP_FULL at full load, °C. */
export const FW_TEMP_MIN = 100;
export const FW_TEMP_FULL = 227;
/** Auxiliary feedwater: total capacity (both pumps), temperature from the condensate storage tank (CST). */
export const AFW_CAPACITY = 80; // kg/s
export const AFW_TEMP = 40; // °C
export const CST_CAPACITY = 1.5e6; // kg
/** SG narrow-range low-low level: reactor trip and AFW auto-start, %; high-high: turbine trip and FW isolation, %. */
export const SG_LEVEL_LOW_LOW = 15;
export const SG_LEVEL_HIGH_HIGH = 85;

// ================================================================ M4: control and protection
// ---------------------------------------------------------------- Rod control
/** Manual rod speed, steps/min (shutdown and control banks). */
export const ROD_SPEED_MANUAL = 48;
/** Automatic rod control: Tavg − Tref error (K) to start moving, stop, and reach full speed. */
export const ROD_AUTO_START = 0.85;
export const ROD_AUTO_STOP = 0.55;
export const ROD_AUTO_FULL = 2.8;
/** Automatic withdrawal is blocked below this turbine load (C-5), fraction of rated. */
export const ROD_AUTO_MIN_LOAD = 0.15;
/** Rod withdrawal block on high power range flux (C-2), %. */
export const ROD_STOP_PR_PCT = 103;

// ---------------------------------------------------------------- Reactor protection system
/** Permissives: P-6 (intermediate range above this current), P-7/P-10, P-8, P-9 (power range %). */
export const P6_IR_AMPS = 1e-10;
export const P10_PR_PCT = 10;
export const P8_PR_PCT = 35;
export const P9_PR_PCT = 50;
export const TRIP_SR_CPS = 1e5;
/** Intermediate range and power range low-setpoint trips (active below P-10), % power. */
export const TRIP_IR_PCT = 25;
export const TRIP_PR_LOW_PCT = 25;
export const TRIP_PR_HIGH_PCT = 109;
export const TRIP_PZR_HIGH_P = 16.55;
export const TRIP_PZR_LOW_P = 13.4;
export const TRIP_PZR_HIGH_LEVEL = 92;
export const TRIP_LOW_FLOW_PCT = 87;
/** Loop ΔT at 100 % power used to normalise the ΔT trips, K. */
export const RATED_LOOP_DT = 31.7;
/** Overtemperature ΔT setpoint (% of rated ΔT) = K1 − K2·(Tavg − 307) + K3·(P − 15.51). */
export const OTDT_K1 = 116;
export const OTDT_K2 = 2.0; // %/K
export const OTDT_K3 = 15; // %/MPa
/** Overpower ΔT setpoint (% of rated ΔT) = K4 − K5·max(0, Tavg − 307). */
export const OPDT_K4 = 110;
export const OPDT_K5 = 1.5; // %/K

// ---------------------------------------------------------------- Safety injection (ESF)
export const SI_LOW_PRESSURE = 12.7; // MPa
/** P-11: the low-pressure SI signal can be blocked below this pressurizer pressure, MPa. */
export const P11_PRESSURE = 13.8;
/** High-head SI: shutoff head, MPa, and flow at zero RCS pressure, kg/s. */
export const SI_SHUTOFF_P = 17.5;
export const SI_MAX_FLOW = 60;
export const RWST_BORON_PPM = 2400;
export const RWST_TEMP = 30; // °C
/** Main feedwater isolates after a reactor trip once Tavg falls below this (P-4 + low Tavg), °C. */
export const FW_ISOLATION_TAVG = 295;

// ---------------------------------------------------------------- Axial power shape (M11)

/** Axial nodes and active core height, m. */
export const AXIAL_NODES = 20;
export const CORE_HEIGHT = 3.66;
/** One-group migration area M² (m²) and the axial reflector savings (m). */
export const AXIAL_MIGRATION_AREA = 0.0065;
export const AXIAL_EXTRAPOLATION = 0.1;
/** Target axial flux difference ΔI at full power (the equilibrium all-rods-out value), and the band about it, % of rated. */
export const AFD_TARGET = -10;
export const AFD_BAND = 5;
/** Axial peak Fz of the full-power equilibrium shape (fuel temperatures are calibrated to it). */
export const FZ_REF = 1.38;
/** Overtemperature ΔT f(ΔI) penalty: none within ±OTDT_FDI_DEADBAND of the target, then this many % of rated ΔT per % of ΔI. */
export const OTDT_FDI_DEADBAND = 12;
export const OTDT_FDI_SLOPE = 2;
