# Unit 1 operator guide

This guide covers the normal operating procedures for Unit 1, a two-loop pressurized water reactor of about 3000 MWt and 1000 MWe. The in-game tutorials (Learn & scenarios screen, key `7`) teach the same procedures step by step.

## Key numbers

| Quantity | Value |
|---|---|
| Rated thermal / electrical output | 3000 MWt / about 996 MWe |
| Normal RCS pressure | 15.51 MPa |
| Tavg programme | 291.7 °C at no load, rising linearly to 307 °C at full load |
| Pressurizer level programme | 25 % at no load, rising to 55 % at full load |
| SG level setpoint | 50 % narrow range |
| No-load steam pressure | 7.6 MPa (full load about 6.8 MPa) |
| Cold shutdown | 60 °C, 2.8 MPa, about 1930 ppm boron, RHR in service |
| Hot standby | 291.7 °C, 15.51 MPa, about 1460 ppm, control banks in |
| Estimated critical position (startup) | Overlap counter about 500 (bank D about 120 steps) at 1460 ppm, no xenon |
| Full-power boron | About 1116 ppm with equilibrium xenon |
| Dilution / boration rate | About 2.5 ppm/min / about 15 ppm/min (10 pcm per ppm) |
| Manual rod speed | 48 steps/min |

## Protection setpoints

| Function | Setpoint | Active |
|---|---|---|
| Source range high flux | 1×10⁵ cps | Below P-6 (intermediate range below 1×10⁻¹⁰ A) |
| Intermediate range / power range low setpoint | 25 % | Until blocked: on line above P-10 (10 %), held until power falls below 10 % |
| Power range high flux | 109 % | Always |
| Overtemperature / overpower ΔT | About 116 % / 110 % of rated ΔT at nominal conditions; lower at high Tavg or low pressure | Always |
| Pressurizer pressure high / low | 16.55 MPa / 13.4 MPa | Low: above P-10 |
| Pressurizer level high | 92 % | Above P-10 |
| RCS flow low | 87 % (core flow above P-10; either loop above P-8, 35 %) | As stated |
| SG level low-low | 15 % narrow range | Always |
| Turbine trip → reactor trip | — | Above P-9 (50 %) |
| Safety injection | Pressurizer pressure 12.7 MPa | Blockable below P-11 (13.8 MPa) |
| PORV / pressurizer safety valves | 16.2 MPa / 17.2 MPa | — |
| SG relief / safety valves | 7.85 MPa / 8.2 MPa | — |

## 1. Cold shutdown to hot standby

1. **Check the start.** Both RCPs running, about 60 °C and 2.8 MPa, RHR in service, low-pressure SI blocked.
2. **Start diluting.** Set the boron target to about 1460 ppm. Dilution from 1930 ppm takes a few hours, so start it now.
3. **First pressure stage.** Set the pressurizer pressure setpoint to about 5 MPa.
4. **Start the heat-up.** Take RHR out of service. Pump heat warms the plant at about 30 K/h (run at 100×).
5. **Keep subcooling above 15 K (and preferably above 20 K)** by raising pressure ahead of temperature:

   | Coolant temperature | Pressure setpoint |
   |---|---|
   | Up to about 150 °C | 5 MPa |
   | 150–230 °C | 10 MPa |
   | Above 230 °C | 15.51 MPa |

   Passing 13.8 MPa clears the low-pressure SI block automatically.
6. **Hot standby.** At about 291 °C the steam generators reach 7.6 MPa. The steam dumps (Auto) then hold steam pressure, which stops the heat-up.
7. **Check boron.** It should be near 1460 ppm before a startup. Check the estimated critical position (ECP) on the Reactor screen.

## 2. Approach to criticality (hot standby to hot zero power)

1. **Before starting:**
   - Shutdown banks out, rods in **Manual**, control banks selected.
   - Note the ECP: overlap counter and bank D position.
2. **Withdraw in stages, letting the counts settle each time** (about a minute with the rods still). Each settled position adds a point to the **1/M plot**. Extrapolate the points to 1/M = 0 to predict criticality.
3. **Approach carefully.** Make each withdrawal about half the remaining distance to the prediction. If the prediction falls well short of the ECP, stop and find out why.
4. **Criticality** is a steady positive startup rate with the rods still. Aim for about 0.5 DPM, and never let it exceed 1–2 DPM.
5. **Level off** at about 1×10⁻⁸ A on the intermediate range by inserting a few steps until the startup rate is near zero. This is **hot zero power**.

## 3. Raising power from hot zero power to full power

1. **Raise power to about 3 %** with small withdrawals (or dilution). Tavg rises slightly above no-load as the core out-produces the steam dumps; the moderator feedback then steadies power.
2. **Start the main feedwater pumps** before about 4 % power. Auxiliary feedwater can't keep up beyond that.
3. **Raise power to about 10 %.**
4. **Latch the turbine.** It rolls to 1800 rpm.
5. **Synchronise** within ±5 rpm of 1800 rpm. **Do this before 25 % power**, or the low-setpoint trips fire.
6. **Load to about 300 MWe.** Keep Tavg near Tref by withdrawing rods as the turbine takes steam.
7. **Switch rods to Auto** above 15 % turbine load.
8. **Load to full power** at a moderate ramp rate (30 MWe/min). Xenon builds for hours after a power increase. Dilute boron in small amounts when the rods approach the top of their travel (overlap counter near 600).

## 4. Reducing power and shutting down

1. **Reduce load** with rods in Auto. Keep the rods above the **rod insertion limit**, borating if needed.
2. **Expect xenon to build for 6–9 hours after a reduction**, pushing rods in further. A later return to full power may need dilution.
3. **Below about 15 % load,** put rods in **Manual** and trip the turbine. Below 50 % (P-9) this does not trip the reactor. The steam dumps take the steam.
4. **Insert the control banks** until the reactor is subcritical (power falling at about −1/3 DPM). Then insert fully. This is **hot standby**.

### Cool-down to cold shutdown

1. **Borate** toward cold-shutdown boron (about 1930 ppm). A cooled-down core gains reactivity.
2. **Cool down on the steam dumps** by lowering the steam pressure setpoint in stages. Stay below about 30 K/h.
3. **Lower pressure behind temperature,** keeping subcooling above 15 K.
4. **Below 13.8 MPa, block low-pressure SI** before pressure reaches 12.7 MPa.
5. **Below 180 °C and 3.1 MPa, place RHR in service.** It finishes the cool-down to 60 °C at about 25 K/h.

## Axial power and ΔI

The ex-core detectors measure power in the top and bottom halves of the core. Their difference, **ΔI** (% of rated), is the axial flux difference; the Reactor screen shows it with the axial power shape.

- At full power with the rods out, ΔI sits near **−10 %**: the coolant heats as it rises, and hotter water moderates less, so power leans to the bottom. The target scales with power, and the band is **±5 %** about it (alarm above 50 % power).
- **Control bank D** shades the top of the core: inserting it pushes ΔI down, withdrawing it lets ΔI rise. Hold Tavg with boron while you use the bank for the shape.
- **Xenon** follows power with a lag of hours. After a load change or a bank movement, xenon builds where power fell and pushes power away again: ΔI swings with a period of about a day. Damp it by moving bank D against the swing, early and in small steps.
- Far outside the target (more than 12 % of ΔI), the **overtemperature ΔT** trip setpoint comes down, 2 % of rated ΔT for each further % of ΔI.

## Responding to transients

- **Reactor trip:**
  - The turbine trips and the steam dumps hold no-load conditions.
  - Feedwater isolates once Tavg falls below 295 °C, and AFW refills the steam generators.
  - Check subcooling, pressurizer level and SG levels. Reset the trip once no trip signal remains.
- **Subcooling margin low:** raise pressure (heaters) or reduce temperature. Saturation at the core exit means the core is close to boiling.
- **Steam generator level:** level **shrinks** after a trip or load decrease and **swells** after an increase, so give feed control time before acting. Cold AFW overcools the plant if left wide open.
- **Instrument faults:** compare the indicated Tavg with the loop hot and cold legs, and the pressure control channel with the pressurizer pressure. If an automatic controller is acting on a bad signal, take it to manual.
- **Leaks:**
  - An SG 1 radiation alarm means a tube leak. Cool down and depressurise to stop it.
  - A rising containment sump means a primary leak. Keep injection running.

## Grid sessions

- **Plan around the forecast.** Ramp the turbine ahead of dispatch changes; the imbalance band is ±20 MWe.
- **Xenon:** after the overnight dip, expect to dilute before the evening peak.
- **Avoid trips and safety injection.** Each costs as much as hours of revenue.

## Working as a crew

In a shared session (**👥 Crew** in the header) the host is the shift supervisor and the others operate the areas the host gives them.

- **Split the work the way a real crew does.** One operator on *Reactor and protection* (rods, boron, trips), one on *Primary and chemistry* (pumps, pressurizer, makeup), one on *Turbine and feed* (turbine, feedwater, steam dumps, grid). The supervisor watches the whole plant, sets the pace, and runs scenarios.
- **Anyone may trip the reactor or acknowledge alarms**, whatever area they hold. Everything else outside your areas is greyed out.
- **Announce before you act.** The event log names each action, but it only tells the others afterwards. Use your own voice or chat channel for "withdrawing bank D", "starting the second feed pump", and the like.
- **Keep the plant at 1× while learning** (the supervisor's *Keep the plant at 1×* rule), so nobody is surprised by accelerated time.
- **If the host must leave**, they can hand the plant to someone else; it carries on from the same moment on the new host's computer.
