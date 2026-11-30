# Unit 1 — PWR Simulator

A browser-based pressurized water reactor simulator that one person can operate. See [PLAN.md](PLAN.md) for the full design and milestones.

**Status:** all planned milestones (M0–M10) are complete. The last one added an advisor that gives contextual hints when the plant needs attention, keyboard control of rods, boron, load and trip, alarm sounds, and performance work. Every screen can be shown as a modern HMI or as a 1970s analog control board, per window. Four in-game tutorials and a written [operator guide](docs/operator-guide.md) teach the operating procedures.

**M11–M12:** an axial power shape (20 nodes over the point kinetics: bank tips, moderator heat-up, fuel temperature and xenon per node; axial offset, ΔI with its target band and alarm, axial xenon oscillations, the overtemperature ΔT f(ΔI) penalty), and coolant properties at the actual RCS pressure.

**M13:** shared sessions. Several people on different computers and networks run one plant together as a crew: the host is the shift supervisor and gives each person control areas; everyone sees every screen, and the event log names who did what. See [Shared sessions](#shared-sessions).

## Development

```bash
npm install
npm run dev        # dev server at http://localhost:5173
npm run check      # lint + typecheck + tests
npm run build      # production build in dist/
```

## Architecture (so far)

| Path | Purpose |
|---|---|
| `src/engine/types.ts` | `PlantModel` contract, tag/input metadata, initial conditions, snapshots |
| `src/engine/engine.ts` | Timer-free fixed-step engine: time scaling, pause/step, slowdown events, input validation, save/restore |
| `src/engine/history.ts` | Multi-resolution ring-buffer trend history (1 s × 1 h, 30 s × 48 h) |
| `src/engine/host.ts` | Runs the engine for a remote UI: frames, history and save/load requests |
| `src/engine/hub.ts` | Routes one simulation to several windows: frames to all, replies to the asker |
| `src/engine/worker.ts` / `sharedWorker.ts` / `client.ts` | Dedicated and shared worker entries, and the UI-side client |
| `src/sim/params.ts` | All plant constants (reactivity budget, kinetics data, rod worths, instrument ranges) |
| `src/sim/core/` | Core physics: point kinetics, the axial shape (`axial.ts`), rods, feedback, xenon/samarium, decay heat, fuel/clad heat transfer, nuclear instruments |
| `src/sim/primary/` | RCS loops and pumps (`rcs.ts`), pressurizer (`pressurizer.ts`), CVCS (`cvcs.ts`) |
| `src/sim/water/` | IAPWS-97 water/steam property tables and the two-phase solver (`scripts/gen_water_tables.py` regenerates them) |
| `src/sim/secondary/` | Steam generator shell side (`steamGenerator.ts`), steam header and MSIVs (`steamHeader.ts`), turbine-generator and EHC (`turbine.ts`), plant wiring, inputs and tags (`secondary.ts`) |
| `src/control/pzrControl.ts` | Pressurizer pressure and level controllers |
| `src/control/secondaryControl.ts` | Steam dumps (pressure and Tavg modes), ARVs, 3-element feedwater, AFW |
| `src/sim/initialConditions.ts` | Starting-state definitions (cold shutdown through 100 % power) |
| `src/sim/unit1/` | The Unit 1 `PlantModel`: state, inputs, tags, initial conditions, step order, protection wiring, alarms, faults (`faults.ts`), scenarios (`scenarios.ts`, `scenarioRunner.ts`), grid mode (`grid.ts`), tutorials (`tutorials.ts`, `tutorialRunner.ts`), operator aids (`aids.ts`) and commands (`index.ts`) |
| `docs/operator-guide.md` | Written operating procedures, key numbers and setpoints |
| `src/control/rodControl.ts` | Automatic rod control (Tavg/Tref, 8–72 steps/min, C-5 withdrawal block) |
| `src/control/rps.ts` | Reactor trips, permissives, SI signal |
| `src/control/annunciator.ts` | Alarm windows: alert, acknowledge, ringback |
| `src/ui/layout/` | Theme-agnostic screen descriptions (panels of widgets bound to tags and inputs) |
| `src/ui/modern/` | Modern HMI: app shell, widgets, mimic, trends, annunciator, styles |
| `src/sim/unit1/advisor.ts` | Advisor rules: contextual hints with persistence delays |
| `src/ui/retro/` | Retro analog theme: needle dials, edgewise meters, lamps, bat-handle toggles, rotary switches, pushbuttons, setpoint stations, and the control-board stylesheet |
| `src/ui/debug/` | Developer panel: every tag and input, quick trend and event log |

The simulation runs in a Web Worker. The UI sends commands to the worker and receives about 20 frames per second of tag values.

### Core model at a glance

| Item | Value |
|---|---|
| Rated power | 3000 MWt |
| Kinetics | 6 delayed-neutron groups, β = 650 pcm, Λ = 20 µs, implicit solver |
| Rods | 2 shutdown and 4 control banks (7000 pcm), S-curve worth, 100-step overlap, 2 s drop |
| Critical boron | about 1460 ppm at hot zero power (no xenon); about 1120 ppm at full power (equilibrium xenon) |
| Coefficients | MTC −23 pcm/K at HZP and −30 pcm/K at HFP; Doppler about −2.5 pcm/K |
| Xenon | −2700 pcm equilibrium at 100 %, peaks about 9 h after a trip |
| Decay heat | 8-group fit to Way–Wigner (about 6 % right after a trip) |
| Protection | See *Control and protection* below |

### Primary system at a glance

| Item | Value |
|---|---|
| Loops | 2 loops of 8300 kg/s; 9 well-mixed nodes; 190 m³ of coolant plus 700 MJ/K of metal |
| RCPs | 6 MW of heat each; 12 s coastdown time constant; one pump running gives 57.5 % flow; natural circulation when both are stopped; cannot start below 2.2 MPa |
| Pressurizer | 45 m³ in saturated equilibrium, with a stratified insurge layer (about 0.07 MPa per % level on insurge). Heaters 0.5 + 1.3 MW; spray up to 25 kg/s; PORVs at 16.2 MPa; safety valves at 17.2 MPa |
| Programmes | Tavg 291.7 → 307 °C and pressurizer level 25 → 55 % from 0 to 100 % power; nominal pressure 15.51 MPa |
| CVCS | Letdown 0, 4.5 or 7.5 kg/s; charging set by the level controller; VCT with auto makeup and holdup diversion; dilute and borate batches (boric acid 7000 ppm) |
| RHR | Simplified heat exchanger for cold shutdown; interlocked off above 3.1 MPa and 180 °C |
| Full-load steam pressure | About 6.8 MPa; no-load 7.6 MPa |

### Secondary plant at a glance

| Item | Value |
|---|---|
| Steam generators | 300 m³ shell side in saturated equilibrium; narrow-range level includes riser voids, so it **swells** on load increases and **shrinks** on trips; heat transfer falls as the tube bundle uncovers |
| Steam header | MSIVs (5 s stroke); header pressure solved each step from SG supply against turbine and dump demand |
| Turbine-generator | About 996 MWe at 100 % (33 % efficiency). Latch, roll at 300 rpm/min, synchronise within ±5 rpm, then load control with a ramp rate. Overspeed trip at 1980 rpm |
| Steam dumps | 40 % capacity. Pressure mode holds header pressure at hot standby; Tavg mode arms on a trip or load rejection |
| Relief | ARV per SG (auto at 7.85 MPa); SG safety valves at 8.2 MPa |
| Feedwater | 2 main feed pumps (one carries about 65 % power), 3-element level control per SG, feed heating with turbine load (227 °C at full power) |
| Auxiliary feedwater | 80 kg/s from the condensate storage tank at 40 °C; auto-starts on SG low-low level or loss of both main feed pumps |
| Turbine trips | Reactor trip, SG high-high level (85 %), overspeed, manual |

### Operator controls (29)

| Area | Controls |
|---|---|
| Reactor | Rod control Auto/Manual; manual bank (control or shutdown banks); Rods OUT and IN; **boron target** (the plant dilutes or borates toward it) |
| Protection | Reactor trip and reset; manual SI, SI reset, low-pressure SI block (below 13.8 MPa); acknowledge alarms |
| Primary | RCP 1 and 2; pressure control Auto/Manual, setpoint, manual heaters and spray; PORVs Closed/Auto/Open; RHR (cools to cold shutdown at about 25 K/h) |
| Turbine | Latch (rolls to 1800 rpm), synchronise, trip, load setpoint, ramp rate |
| Steam and feedwater | Steam dumps Off/Auto, steam pressure setpoint (off line), MSIVs, main feedwater pumps, AFW Off/Auto/Run |

Always automatic: pressurizer level and letdown, SG feedwater valves, AFW valves, ARVs, and the steam dump mode (steam pressure off line, Tavg on line).

### Control and protection

| Item | Behaviour |
|---|---|
| Automatic rods | Hold Tavg on Tref (from turbine load): start at 0.85 K error, stop at 0.55 K, 8–72 steps/min; no automatic withdrawal below 15 % turbine load |
| Permissives | P-6 (IR above 1e-10 A) blocks the source range trip. P-10 (10 %) enables the at-power trips; the 25 % IR and PR low-setpoint trips block when the generator is on line and stay blocked until power falls below 10 %. P-8 (35 %) enables the single-loop flow trip; P-9 (50 %) enables the turbine-trip reactor trip |
| Reactor trips | Manual, SI, source range (1e5 cps), IR and PR low setpoint (25 %), PR high (109 %), overtemperature ΔT, overpower ΔT, pressurizer pressure high (16.55 MPa) and low (13.4 MPa), pressurizer level high (92 %), RCS flow low (87 %), SG level low-low (15 %), turbine trip. The first-out is recorded |
| Safety injection | On pressurizer pressure below 12.7 MPa (blockable below 13.8 MPa) or manually. It trips the reactor, injects 2400 ppm borated water (high-head pumps, 17.5 MPa shutoff), isolates feedwater and starts AFW |
| Feedwater isolation | On SI, SG high-high level, or a reactor trip with Tavg below 295 °C (cleared by trip reset) |
| Rod stop | Withdrawal blocked above 103 % power |
| Alarms | 35 windows (flashing, acknowledged, ringback); important ones also post to the event log |

**Try it:**
- **Approach to criticality:** start from **Hot standby** and hold **Rods OUT** at 20x. Criticality is expected with control bank D near 120 steps.
- **Load following:** at **100% power**, set the turbine **Load setpoint** to 600 MWe. Automatic rods follow, and Tavg tracks Tref.
- **Reactor trip:** start from **100% power** and press **Reactor trip**. The turbine trips, the steam dumps open and SG levels shrink, then everything settles at no-load.
- **Load change with manual rods:** at **50% power** set rod control to **Manual** and raise the **Load setpoint**. Watch the SG level swell, then recover; Tavg falls below Tref until you withdraw rods or dilute.
- **Turbine trip and re-sync:** at **50% power** trip the turbine. The reactor stays up, the dumps carry the steam and auto rods cut power. Then latch, wait for 1800 rpm, synchronise and reload.
- **Heatup:** start from **Cold shutdown**, switch off **RHR**, and run at 100x. The plant heats up at about 30 K/h on pump heat. Raise the pressure setpoint ahead of temperature to keep subcooling margin. Above 13.8 MPa the SI block clears by itself.

### Interface

| Screen | What's on it |
|---|---|
| Overview (`1`) | Animated plant mimic (click a component to open its screen); plant status; rod mode, boron target and reactor trip; turbine load |
| Reactor (`2`) | Source, intermediate and power range; rod positions and rod control; startup aids (1/M plot, estimated critical position, critical boron); reactivity breakdown; boron; core heat; power trend |
| Primary (`3`) | Coolant temperatures and flow; RCPs; pressurizer with setpoints and relief valves; pressure control; inventory and RHR; pressurizer trends |
| Secondary (`4`) | Both steam generators; turbine-generator (latch, synchronise, load); steam dumps and MSIVs; feedwater and AFW; trends |
| Protection (`5`) | Trip status and first-out; permissives; ΔT trip margins; safety injection |
| Trends (`6`) | Power, temperatures, pressure, levels, reactivity and source range; spans from 5 minutes to 48 hours, with hover readout |
| Grid (`8`) | Grid session setup and report, dispatch target vs. output, forecast chart (target, price and actual output), score breakdown and shift log |
| Learn & scenarios (`7`) | Tutorials, current scenario with live objectives, the scenario library, and fault injection for the sandbox |
| Debug (`0`) | The developer panel: every tag and input. Also available alone at `?debug` |

**Multiple monitors:** **⧉ New window** in the header opens another window on the same running plant. Drag it to a second monitor and pick any screen; every window controls the same simulation, and closing one leaves the others running. This uses a SharedWorker. In browsers without it, such as Chrome on Android, the button is hidden. A separate browser tab is still an independent plant.

### Shared sessions

**👥 Crew** in the header runs the plant with other people, on other computers and networks.

- **Hosting.** Enter your name and press **Start a session**. The plant keeps running in your browser and you are the *shift supervisor*: you alone control time, restarts, saves, scenarios, faults, grid sessions and tutorials. Invite people with a **room code** (needs a session relay, below) or an **invitation code** (no server: you send the code by chat, they send a reply code back, you paste it).
- **Joining.** Open the link the host sent, or **Crew → Join someone’s session**, and enter the room code or paste the invitation code. The host lets each person in, as an operator or an observer.
- **Control areas.** The host gives operators areas: *Reactor and protection*, *Primary and chemistry*, *Turbine and feed*. Each area has one holder at a time; everyone sees every screen, and controls outside your areas are greyed out. Any operator may acknowledge alarms and trip the reactor. **Free for all** lets every operator use every control; **Keep the plant at 1×** locks the speed for crew training.
- **Who did what.** Actions go to everyone's event log with a name ("Anna: Reactor trip"). A held button (rods) stays pressed while anyone holds it and is released if its holder drops out.
- **Dropping out and handing over.** Someone who drops out (or reloads) is let straight back in with the same areas. **Hand over the plant** moves the plant to another person's computer; with a room code everyone, the old host included, follows automatically.

How it works: the host's browser runs the one and only simulation, and each person gets their own port on it over a WebRTC data channel, receiving the same frames a second local window would (ten a second). Nothing is kept in step, so nothing can drift apart. A joiner only sends inputs and commands, which the host checks against their role; they cannot read the host's files. Most home and mobile connections connect directly through a public STUN server; strict office or carrier networks may need a TURN relay, which either side can add under **Connection settings**.

The alarm panel (41 annunciator windows) and the event log are always on the right. The header shows the clock, speed, key readings and trip status; the **Plant** menu holds restart, quick save/load, file export/import and the options below.

**Advisor:** outside the tutorials, the advisor panel above the alarms suggests what to do when the plant needs attention: a fast startup rate, Tavg drifting with rods in manual, rods approaching the insertion limit as xenon builds, low steam generator level, a small ΔT trip margin, drifting off the grid dispatch, or how to recover after a trip. A hint appears only after its condition has lasted a while (a few seconds for urgent ones, a minute or two for advice), links to the screen with the controls, and disappears when the condition clears. Dismiss a hint with ×, or turn the advisor off in the Plant menu (`H`).

**Alarm sounds:** synthesised in the browser (no audio files):

| Sound | When |
|---|---|
| Two-tone chime, repeating every 2.5 s | Annunciator windows flashing and not yet acknowledged |
| Soft single tone, every 6 s | Ringback: an acknowledged alarm has cleared and waits for reset (only while nothing is flashing) |
| Klaxon, three falling blasts | Reactor trip |
| Rising whoop, twice | Safety injection actuated |
| Two short pips | The advisor raises an urgent hint |

Sound is set per window, so a second monitor does not double it: on in the main window, off in windows opened with **New window**. Toggle it with the 🔔/🔕 button by **Acknowledge** or `M`; the Plant menu also has a volume control. Browsers start audio only after a click or key press, so sounds begin after your first interaction.

**Themes:** the header button (**▣ Modern** / **◉ Retro**) switches the window between the modern HMI and a retro analog control board. The retro board draws readings as needle dials and edgewise meters with coloured warning and alarm arcs, switches as bat-handle toggles, selectors as rotary switches (click a position, or the knob to step), commands as pushbuttons (red mushroom heads for trips and safety injection) and setpoints as stations with −/+ buttons (Shift for ×10) and a typed value. Annunciators become backlit tiles and trends become paper strip charts. The choice is per window, so one monitor can show the board and another the HMI; new windows start with the last theme chosen.

Screens are described as data in `src/ui/layout/screens.ts` and drawn by either renderer (`src/ui/modern/` or `src/ui/retro/`), so both themes always show the same indications and controls.

### Tutorials

| Tutorial | Starts at | Teaches |
|---|---|---|
| 1. Cold shutdown to hot standby | Cold shutdown | The screens; dilution; raising pressure ahead of temperature; taking RHR out; reaching hot standby |
| 2. Approach to criticality | Hot standby | ECP, withdrawing in stages, the 1/M plot, recognising criticality, levelling off at hot zero power |
| 3. Raising power | Hot zero power | Raising power, main feedwater, latching and synchronising the turbine, loading on auto rods, xenon and dilution |
| 4. Reducing power and shutting down | 100 % | Unloading with auto rods, the insertion limit and xenon, taking the turbine off line, inserting rods to hot standby |

A docked panel on the right shows each step with its instruction, a "Why?" explanation, hints if you're stuck and warnings (for example low subcooling). **Show me** opens the right screen and highlights the controls involved. The tutorial can pause at each new step and suggests a speed for slow stretches. Steps complete themselves when their condition is met; steps without a condition advance with **Next**. Completed tutorials are ticked in the library. Tutorials run inside the simulation, so they are saved with the game.

### Scenarios and faults

| Scenario | Starts at | What you do |
|---|---|---|
| Approach to criticality | Hot standby | Pull rods to criticality and level off in the intermediate range (fails above 2 DPM) |
| Heat-up to hot standby | Cold shutdown | Take RHR out and heat up on pump heat, keeping subcooling above 10 K |
| Power ascension | Hot zero power | Raise power, start main feed, synchronise before 25 %, reach 950 MWe on auto rods |
| Load following | 100 % | Drop to 600–650 MWe for 30 minutes, then return to full load against xenon |
| Restart against xenon | Hot standby, 2 h after a trip | Regain criticality and 10 % power within 4 hours |
| RCP trip, loss of main feedwater, stuck-open PORV, SG tube rupture, small-break LOCA, loss of offsite power, Tavg channel failure, steam line break | Power | An unannounced fault; diagnose it and reach the stated safe state |

Scenarios run inside the simulation, so they are saved with the game. A scenario passes when every objective has held for its required time, and fails on its failure conditions (for example a trip, loss of subcooling or a release). The debrief names the fault that was injected.

**Faults** (Scenarios screen, sandbox only): RCP 1 trip, PORV stuck open (isolate with the block valves), spray valve stuck open, heater failure, small-break LOCA, SG 1 tube rupture, dropped rod, rod control failure, Tavg channel failing high, pressure control channel failing low, loss of main feedwater, AFW failure, steam line break, loss of condenser vacuum, spurious turbine trip, and loss of offsite power.

Model notes for faults: the loops cannot boil, so when coolant reaches saturation, flashing holds RCS pressure at the saturation pressure of the hottest coolant (the pressurizer gets the energy). There is no containment model: LOCA water simply leaves.

### Grid mode and scoring

Pick a demand profile on the Grid screen and the unit is dispatched in 15-minute blocks, with a forecast 6 hours ahead:

| Profile | Length | Character |
|---|---|---|
| Typical day | 24 h | Deep overnight dip, morning ramp, evening peak with the highest prices |
| Working week | 7 days | Weekdays like the typical day; lighter, cheaper weekends; xenon planning matters |
| Volatile market | 24 h | Large, frequent swings and price spikes |

Follow the target with the turbine load setpoint, or switch on **Follow grid dispatch automatically** and concentrate on the reactor. A session can start at 100 % power, or at hot zero power with three hours to get on line.

| Money | Rule |
|---|---|
| Revenue | Output (MWh) × current price |
| Imbalance | Energy outside ±20 MWe of the target, charged at 1.5 × price |
| Reactor trip / safety injection | $250,000 / $1,000,000 each |
| Safety limits | $200 per second with subcooling below 15 K, pressure outside 14.2–16.4 MPa, fuel centreline above 2300 °C, power above 103 %, or a relief/safety valve open |
| Boron processing | $40 per tonne of makeup water |

**Score = profit × difficulty multiplier**. The multiplier starts at 1.0: +0.3 for time with rods in manual, +0.15 for time with pressure control in manual, and +0.5 with random equipment faults. Auto-dispatch takes off 0.2. Losses are not multiplied. Random faults (one roughly every 6 hours) are unannounced, and maintenance repairs them after 10 minutes to 3 hours. Sessions are deterministic from their seed and are saved with the game.

### Keyboard shortcuts

| Key | Action |
|---|---|
| Space | Pause / resume |
| `[` / `]` | Slower / faster |
| `1`–`8`, `0` | Switch screen |
| `T` | Switch this window between modern and retro |
| `W` / `S` (hold) | Withdraw / insert rods (manual rod control) |
| `D` / `B` | Dilute / borate: boron target −5 / +5 ppm (with Shift: 1 ppm) |
| `Shift`+`X` | Manual reactor trip |
| `-` / `+` | Load setpoint −10 / +10 MWe (with Shift: 50 MWe) |
| `A` | Acknowledge alarms |
| `M` | Alarm sounds on / off (this window) |
| `H` | Advisor hints on / off |
| `?` | Show all shortcuts |

## Deployment

Pushes to `main` deploy to GitHub Pages through `.github/workflows/pages.yml`. Before the first deploy, enable it once in the repository: **Settings → Pages → Source: GitHub Actions**.

**Session relay (optional).** Room codes need a small relay, `server/relay.mjs`: plain Node, no dependencies (`npm run relay`, port from `PORT`, default 8787). It only passes the one-off connection messages; the plant itself goes peer to peer. Host it anywhere that runs Node, then either enter its address under **Crew → Connection settings** or build the site with `VITE_SESSION_RELAY=https://your-relay` to make it the default. Without a relay, invitation codes still work.

**Checking sessions end to end:** `npm run e2e:session` builds the site and runs a host and joiners in separate Chromium profiles over real WebRTC: room codes, areas, named log entries, reconnecting, hand-over and invitation codes. It needs Playwright.
