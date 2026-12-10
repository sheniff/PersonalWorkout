import { DELOAD_REPS, DELOAD_WEEK, TOTAL_PHASES, getWorkoutsFor } from './program';
import { PPL_DELOAD_WEEK, pplWorkoutsFor } from './ppl';
import type { RoutineId, Session, Workout } from './types';

/**
 * Everything the app needs to know to run a routine: its calendar, its
 * workouts, and how its deload behaves. Each routine keeps its own position
 * (see `Settings.routineProgress`), so switching between them never loses
 * your place in either.
 */
export interface Routine {
  id: RoutineId;
  name: string;
  /** Short label for tags and the switcher. */
  tag: string;
  /** One line under the name in the switcher. */
  summary: string;
  /** Phases per pass through the routine. */
  phases: number;
  /** The last week of each phase, which is the deload. */
  deloadWeek: number;
  /** Reps per deload set, or null to keep the slot's own range. */
  deloadReps: number | null;
  /** What the deload asks of you, for the Today card. */
  deloadNote: string;
  /** One sentence on how the calendar runs. */
  structure: string;
  workoutsFor: (phase: number, week: number) => Workout[];
  /** "Phase 3 · Week 2", "Week 6", "Deload"… */
  periodLabel: (phase: number, week: number) => string;
  /** What a full pass is called: a "Round" of BLS, a "Cycle" of PPL. */
  passLabel: string;
}

export const ROUTINES: Record<RoutineId, Routine> = {
  bls: {
    id: 'bls',
    name: 'Bigger Leaner Stronger',
    tag: 'BLS',
    summary: '5 days · heavy 4–6 reps',
    phases: TOTAL_PHASES,
    deloadWeek: DELOAD_WEEK,
    deloadReps: DELOAD_REPS,
    deloadNote: '2 sets of 3 reps at your last hard-set weight',
    structure: '4 training weeks then a deload week, then the next phase.',
    workoutsFor: getWorkoutsFor,
    periodLabel: (phase, week) =>
      week === DELOAD_WEEK ? `Phase ${phase} · Deload` : `Phase ${phase} · Week ${week}`,
    passLabel: 'Round',
  },
  ppl: {
    id: 'ppl',
    name: 'Hybrid Calisthenics',
    tag: 'HYBRID',
    summary: '6 days · hybrid 6–20 reps',
    phases: 1,
    deloadWeek: PPL_DELOAD_WEEK,
    deloadReps: null,
    deloadNote: '2 easy sets per exercise in the usual rep range',
    structure: '8 training weeks — new exercises from week 5 — then a deload week.',
    workoutsFor: (_phase, week) => pplWorkoutsFor(week),
    periodLabel: (_phase, week) => (week === PPL_DELOAD_WEEK ? 'Deload week' : `Week ${week}`),
    passLabel: 'Cycle',
  },
};

export const ROUTINE_LIST: Routine[] = [ROUTINES.bls, ROUTINES.ppl];

export function getRoutine(id: RoutineId | undefined): Routine {
  return (id && ROUTINES[id]) || ROUTINES.bls;
}

/**
 * Which routine a session belongs to. Read from the workout id rather than a
 * stored field, so sessions sync through the existing tables unchanged and
 * every session logged before routines existed is BLS by construction.
 */
export function routineIdOf(session: Pick<Session, 'workoutId'>): RoutineId {
  return session.workoutId.startsWith('ppl-') ? 'ppl' : 'bls';
}

export function routineOf(session: Pick<Session, 'workoutId'>): Routine {
  return ROUTINES[routineIdOf(session)];
}

/** The planned workout a session was started from, if it still exists. */
export function sessionWorkout(session: Session): Workout | undefined {
  return routineOf(session)
    .workoutsFor(session.phase, session.week)
    .find((w) => w.index === session.workoutIndex);
}
