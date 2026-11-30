/** Runs the active tutorial inside the simulation (so progress is saved with the game). */
import type { StepContext, TagValues } from '../../engine/types';
import { readPlant } from './read';
import type { Unit1State } from './state';
import { tutorialById } from './tutorials';

export interface TutorialRun {
  id: string;
  step: number;
  /** Simulated seconds on the current step, and seconds the check has held. */
  stepTime: number;
  held: number;
  status: 'running' | 'complete' | 'failed';
  message: string;
  checkClock: number;
  /** Active warning texts, refreshed with each check. */
  warnings: string[];
}

const scratch: TagValues = {};

export function newTutorialRun(id: string): TutorialRun {
  if (!tutorialById(id)) throw new Error(`Unknown tutorial: ${id}`);
  return { id, step: 0, stepTime: 0, held: 0, status: 'running', message: '', checkClock: 0, warnings: [] };
}

function enterStep(run: TutorialRun, step: number, total: number): void {
  run.step = Math.max(0, Math.min(total - 1, step));
  run.stepTime = 0;
  run.held = 0;
}

/** Player navigation: Next (or skip) and Back. */
export function tutorialNavigate(s: Unit1State, dir: 1 | -1): void {
  const run = s.tutorial;
  if (!run || run.status !== 'running') return;
  const def = tutorialById(run.id)!;
  if (dir > 0 && run.step === def.steps.length - 1) {
    run.status = 'complete';
    run.message = 'Tutorial complete';
    return;
  }
  enterStep(run, run.step + dir, def.steps.length);
}

export function stepTutorial(s: Unit1State, dt: number, ctx: StepContext): void {
  const run = s.tutorial;
  if (!run || run.status !== 'running') return;
  const def = tutorialById(run.id);
  if (!def) return;
  run.stepTime += dt;
  run.checkClock += dt;
  if (run.checkClock < 1 - 1e-9) return;
  const elapsed = run.checkClock;
  run.checkClock = 0;

  readPlant(s, scratch);
  run.warnings = def.warnings.filter((w) => w.check(scratch, s)).map((w) => w.text);

  // A trip ends every tutorial except the shutdown one, where the reactor is meant to go subcritical.
  if (s.core.tripped && def.id !== 'tut-shutdown') {
    run.status = 'failed';
    run.message = 'The reactor tripped. Restart the tutorial to try again.';
    ctx.emit({ kind: 'message', text: `Tutorial stopped: reactor trip` });
    return;
  }

  const step = def.steps[run.step]!;
  if (!step.check) return;
  if (step.check(scratch, s)) {
    run.held += elapsed;
    if (run.held >= (step.hold ?? 0)) {
      ctx.emit({ kind: 'message', text: `Tutorial step done: ${step.title}` });
      enterStep(run, run.step + 1, def.steps.length);
    }
  } else run.held = 0;
}
