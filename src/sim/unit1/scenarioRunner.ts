/** Runs the active scenario inside the simulation: events, objectives and failures. */
import type { StepContext, TagValues } from '../../engine/types';
import { FAULTS } from './faults';
import { readPlant } from './read';
import { scenarioById } from './scenarios';
import type { ScenarioRun, Unit1State } from './state';

const CHECK_INTERVAL = 1; // s
const scratch: TagValues = {};

export function newScenarioRun(id: string): ScenarioRun {
  const def = scenarioById(id);
  if (!def) throw new Error(`Unknown scenario: ${id}`);
  return {
    id,
    status: 'running',
    message: '',
    objectives: def.objectives.map(() => ({ done: false, held: 0 })),
    firedEvents: [],
    faultLog: [],
    checkClock: 0,
  };
}

export function stepScenario(s: Unit1State, dt: number, ctx: StepContext): void {
  const run = s.scenario;
  if (!run || run.status !== 'running') return;
  const def = scenarioById(run.id);
  if (!def) return;
  const now = ctx.simTime + dt;

  // Timed events (fault injections and messages).
  (def.events ?? []).forEach((ev, i) => {
    if (now < ev.at || run.firedEvents.includes(i)) return;
    run.firedEvents.push(i);
    if (ev.fault) s.faults[ev.fault] = true;
    if (ev.message) ctx.emit({ kind: 'message', text: ev.message });
    else if (ev.fault) {
      // Faults are not announced: the operator must recognise them. Record it for the debrief.
      const label = FAULTS.find((f) => f.id === ev.fault)?.label ?? ev.fault;
      run.faultLog.push(`${label} at ${Math.round(ev.at)} s`);
    }
  });

  run.checkClock += dt;
  if (run.checkClock < CHECK_INTERVAL - 1e-9) return;
  const elapsed = run.checkClock;
  run.checkClock = 0;

  readPlant(s, scratch);
  const end = (status: 'passed' | 'failed', message: string) => {
    run.status = status;
    run.message = message;
    ctx.emit({ kind: 'message', text: status === 'passed' ? `SCENARIO COMPLETE: ${def.title}` : `SCENARIO FAILED: ${message}` });
    ctx.emit({ kind: 'slowdown', reason: status === 'passed' ? 'Scenario complete' : 'Scenario failed' });
  };

  for (const f of def.failures) {
    if (f.check(scratch, s)) return end('failed', f.label);
  }
  if (def.timeLimit !== undefined && now > def.timeLimit) return end('failed', 'Time limit reached');

  for (let i = 0; i < def.objectives.length; i++) {
    const o = def.objectives[i]!;
    const r = run.objectives[i]!;
    if (r.done) continue;
    if (o.check(scratch, s)) {
      r.held += elapsed;
      if (r.held >= (o.hold ?? 0)) {
        r.done = true;
        ctx.emit({ kind: 'message', text: `Objective complete: ${o.label}` });
      }
    } else r.held = 0;
    if (def.sequential && !r.done) break;
  }
  if (run.objectives.every((r) => r.done)) end('passed', 'All objectives complete');
}
