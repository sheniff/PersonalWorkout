import { EXERCISES, getExercise } from '../data/exercises';
import { type Routine, routineIdOf, routineOf, sessionWorkout } from '../data/routines';
import type {
  Exercise,
  ExerciseState,
  Progress,
  Session,
  SetKind,
  SetLog,
  Settings,
  Unit,
  Workout,
} from '../data/types';
import { uid } from './format';
import {
  convertWeight,
  increment,
  isTimed,
  progressionStep,
  roundToIncrement,
  usesWeight,
} from './units';

export type RepRange = [number, number];

/**
 * The key an exercise's rolling memory is stored under. A lift done in its
 * usual range keeps its plain slug — so everything logged before routines
 * existed still lines up — while the same lift in another range gets its own
 * entry: squats for 12–15 must not seed the weight for squats at 4–6.
 */
export function stateKey(slug: string, range: RepRange): string {
  const own = EXERCISES[slug]?.repRange;
  if (own && own[0] === range[0] && own[1] === range[1]) return slug;
  return `${slug}@${range[0]}-${range[1]}`;
}

export function stateFor(
  states: Record<string, ExerciseState>,
  slug: string,
  range: RepRange,
): ExerciseState | undefined {
  return states[stateKey(slug, range)];
}

/** The rep range a workout asks for on an exercise. */
export function slotRange(workout: Workout | undefined, slug: string): RepRange {
  const slot = workout?.slots.find((s) => s.slug === slug && s.repRange);
  return slot?.repRange ?? getExercise(slug).repRange;
}

export function sessionRange(session: Session, slug: string): RepRange {
  return slotRange(sessionWorkout(session), slug);
}

/** Prescribed rest after a hard set of this exercise, if the program sets one. */
export function sessionRest(session: Session, slug: string): number | undefined {
  return sessionWorkout(session)?.slots.find((s) => s.slug === slug)?.rest;
}

export interface PlannedSet {
  kind: SetKind;
  reps: number;
  weight: number | null;
  /** Shown next to warm-up sets, e.g. "50%". */
  note?: string;
}

/**
 * The warm-up ramp from the program: two light sets, one moderate, one heavy
 * single, all relative to the first hard set's weight.
 */
const RAMP: { reps: number; pct: number }[] = [
  { reps: 12, pct: 0.5 },
  { reps: 10, pct: 0.5 },
  { reps: 4, pct: 0.7 },
  { reps: 1, pct: 0.9 },
];

export function buildWarmups(
  exercise: Exercise,
  workingWeight: number | null,
  unit: Unit,
): PlannedSet[] {
  // Bodyweight and timed movements get a couple of easy sets instead of a
  // percentage ramp — there is nothing to load.
  if (!usesWeight(exercise.load) || exercise.load === 'bodyweight_plus') {
    if (isTimed(exercise.load)) {
      return [{ kind: 'warmup', reps: 20, weight: null, note: 'easy' }];
    }
    return [
      { kind: 'warmup', reps: 8, weight: exercise.load === 'bodyweight_plus' ? 0 : null, note: 'bodyweight' },
    ];
  }

  const step = increment(exercise.load, unit);
  return RAMP.map(({ reps, pct }) => ({
    kind: 'warmup' as const,
    reps,
    weight:
      workingWeight == null
        ? null
        : Math.max(step, roundToIncrement(workingWeight * pct, step)),
    note: `${Math.round(pct * 100)}%`,
  }));
}

/**
 * What the app suggests for the next hard set of an exercise.
 *
 * Double progression: once the top of the rep range is reached, the weight goes
 * up and the rep target drops back to the bottom of the range. Otherwise the
 * last values the user actually selected carry forward untouched.
 */
/**
 * The last weight used, in the unit the app is currently showing. Converting
 * kg to lb lands on values no gym has plates for, so a converted number is
 * snapped back to a loadable increment; a number already in the right unit is
 * left exactly as the user entered it.
 */
function carriedWeight(
  exercise: Exercise,
  state: ExerciseState | undefined,
  unit: Unit,
): number | null {
  if (!state || state.lastWeight == null) return null;
  if (state.unit === unit) return state.lastWeight;
  return roundToIncrement(
    convertWeight(state.lastWeight, state.unit, unit),
    increment(exercise.load, unit),
  );
}

export function suggestHardSet(
  exercise: Exercise,
  state: ExerciseState | undefined,
  unit: Unit,
  range: RepRange = exercise.repRange,
): { reps: number; weight: number | null } {
  const [min, max] = range;
  const lastWeight = carriedWeight(exercise, state, unit);

  if (!state || state.lastReps == null) {
    return { reps: min, weight: lastWeight };
  }

  if (state.lastReps >= max) {
    if (lastWeight == null || !usesWeight(exercise.load)) {
      // Nothing to load: push the rep target up instead.
      return { reps: state.lastReps + (isTimed(exercise.load) ? 5 : 1), weight: lastWeight };
    }
    const step = progressionStep(exercise.load, unit);
    return {
      reps: min,
      weight: roundToIncrement(lastWeight + step, increment(exercise.load, unit)),
    };
  }

  return { reps: Math.min(Math.max(state.lastReps, min), max), weight: lastWeight };
}

/**
 * Deload sets: the routine's deload reps (or the bottom of the range, when it
 * keeps its ranges) at the last hard-set weight, with no progression.
 */
function suggestDeloadSet(
  exercise: Exercise,
  state: ExerciseState | undefined,
  unit: Unit,
  deloadReps: number | null,
  range: RepRange,
): { reps: number; weight: number | null } {
  return {
    reps: isTimed(exercise.load) || deloadReps == null ? range[0] : deloadReps,
    weight: carriedWeight(exercise, state, unit),
  };
}

/** The key a swap is remembered under: this slot, in this workout. */
export function slotKey(workoutId: string, slotIndex: number): string {
  return `${workoutId}:${slotIndex}`;
}

/** The exercise actually being done in a slot, after any swap. */
export function resolveSlot(
  workoutId: string,
  slotIndex: number,
  slug: string,
  substitutions: Record<string, string>,
): string {
  const swapped = substitutions[slotKey(workoutId, slotIndex)];
  return swapped && EXERCISES[swapped] ? swapped : slug;
}

export function planWorkout(
  workout: Workout,
  isDeload: boolean,
  states: Record<string, ExerciseState>,
  unit: Unit,
  includeWarmups: boolean,
  substitutions: Record<string, string> = {},
  deloadReps: number | null = null,
): SetLog[] {
  const sets: SetLog[] = [];
  // Session-global, not per-exercise: `order` is what the sets come back sorted
  // by after a sync, so restarting it per exercise interleaved them.
  let order = 0;

  for (const [slotIndex, slot] of workout.slots.entries()) {
    const slug = resolveSlot(workout.id, slotIndex, slot.slug, substitutions);
    const exercise = getExercise(slug);
    // A swapped-in exercise brings its own range; the slot's is for its lift.
    const range: RepRange = slug === slot.slug ? (slot.repRange ?? exercise.repRange) : exercise.repRange;
    const state = stateFor(states, slug, range);
    const suggestion = isDeload
      ? suggestDeloadSet(exercise, state, unit, deloadReps, range)
      : suggestHardSet(exercise, state, unit, range);

    const push = (planned: PlannedSet) => {
      sets.push({
        id: uid(),
        exerciseSlug: slug,
        order: order++,
        kind: planned.kind,
        targetReps: planned.reps,
        targetWeight: planned.weight,
        reps: planned.reps,
        weight: planned.weight,
        unit,
        completed: false,
        completedAt: null,
      });
    };

    if (slot.warmup && includeWarmups) {
      for (const wu of buildWarmups(exercise, suggestion.weight, unit)) push(wu);
    }
    for (let i = 0; i < slot.sets; i += 1) {
      push({ kind: 'hard', reps: suggestion.reps, weight: suggestion.weight });
    }
  }

  return sets;
}

export interface SetEntry {
  set: SetLog;
  /** Position in `session.sets`, which is what the edit helpers address. */
  index: number;
}

export interface SetGroup {
  slug: string;
  entries: SetEntry[];
}

function sortEntries(entries: SetEntry[]): SetEntry[] {
  return [...entries].sort((a, b) => {
    if (a.set.kind !== b.set.kind) return a.set.kind === 'warmup' ? -1 : 1;
    return a.index - b.index;
  });
}

/**
 * Sets grouped by exercise, in the order the program lists them.
 *
 * Deliberately *not* "consecutive runs of the same slug". A synced session
 * arrives sorted by `set_order`, and sessions written before that counter was
 * session-global carry one sequence per exercise — which interleaves the
 * exercises and shatters an adjacency-based grouping into one group per set.
 * Bucketing by slug reads those sessions correctly without a migration.
 *
 * Within a bucket the stored order still holds: sorting the whole array by
 * `set_order` leaves each exercise's own sets ascending among themselves.
 *
 * No workout in this program lists the same exercise twice; if one ever did,
 * its sets would merge into a single group.
 */
export function groupSets(session: Session): SetGroup[] {
  const buckets = new Map<string, SetEntry[]>();
  session.sets.forEach((set, index) => {
    const bucket = buckets.get(set.exerciseSlug);
    if (bucket) bucket.push({ set, index });
    else buckets.set(set.exerciseSlug, [{ set, index }]);
  });

  const planned = sessionWorkout(session);
  const slotRank = new Map<string, number>();
  (planned?.slots ?? []).forEach((slot, i) => {
    if (!slotRank.has(slot.slug)) slotRank.set(slot.slug, i);
  });

  return [...buckets.entries()]
    .map(([slug, entries], appearance) => ({
      slug,
      entries: sortEntries(entries),
      // `order` is session-global on current data, so its minimum recovers the
      // program order without matching slugs — which is what lets a substituted
      // exercise stay in its slot. Legacy sessions numbered per exercise, so
      // every minimum is 0 and the slot rank breaks the tie instead.
      rank: Math.min(...entries.map((e) => e.set.order)),
      slotRank: slotRank.get(slug) ?? Number.MAX_SAFE_INTEGER,
      appearance,
    }))
    .sort(
      (a, b) => a.rank - b.rank || a.slotRank - b.slotRank || a.appearance - b.appearance,
    )
    .map(({ slug, entries }) => ({ slug, entries }));
}

export function createSession(
  routine: Routine,
  progress: Progress,
  workout: Workout,
  states: Record<string, ExerciseState>,
  settings: Settings,
): Session {
  const deload = progress.week === routine.deloadWeek;
  const now = new Date().toISOString();
  return {
    id: uid(),
    phase: progress.phase,
    week: progress.week,
    block: progress.block,
    isDeload: deload,
    workoutId: workout.id,
    workoutName: workout.name,
    workoutIndex: workout.index,
    startedAt: now,
    completedAt: null,
    notes: '',
    sets: planWorkout(
      workout,
      deload,
      states,
      settings.unit,
      settings.showWarmups,
      settings.substitutions,
      routine.deloadReps,
    ),
    updatedAt: now,
  };
}

/**
 * The hard sets from the last time this exercise was trained in the same rep
 * range, so today's targets can be read against comparable work — whichever
 * routine it was logged under.
 */
export function previousHardSets(
  sessions: Session[],
  slug: string,
  excludeSessionId: string,
  range: RepRange,
): SetLog[] {
  const key = stateKey(slug, range);
  const prior = sessions
    .filter(
      (s) =>
        s.completedAt &&
        s.id !== excludeSessionId &&
        s.sets.some((x) => x.exerciseSlug === slug && x.kind === 'hard' && x.completed) &&
        stateKey(slug, sessionRange(s, slug)) === key,
    )
    .sort(
      (a, b) =>
        new Date(b.completedAt ?? b.startedAt).getTime() -
        new Date(a.completedAt ?? a.startedAt).getTime(),
    )[0];

  if (!prior) return [];
  const group = groupSets(prior).find((g) => g.slug === slug);
  return (group?.entries ?? [])
    .filter((e) => e.set.kind === 'hard' && e.set.completed)
    .map((e) => e.set);
}

/**
 * Swap one exercise for another inside a session, re-planning its sets from the
 * new exercise's own history and rep range. Only ever called for an exercise
 * with nothing logged yet, so no performed work is discarded.
 */
export function replaceExercise(
  session: Session,
  fromSlug: string,
  toSlug: string,
  states: Record<string, ExerciseState>,
  settings: Settings,
): SetLog[] {
  const group = groupSets(session).find((g) => g.slug === fromSlug);
  if (!group || group.entries.length === 0) return session.sets;

  const exercise = getExercise(toSlug);
  const range = sessionRange(session, toSlug);
  const state = stateFor(states, toSlug, range);
  const suggestion = session.isDeload
    ? suggestDeloadSet(exercise, state, settings.unit, routineOf(session).deloadReps, range)
    : suggestHardSet(exercise, state, settings.unit, range);

  const hardCount = group.entries.filter((e) => e.set.kind === 'hard').length;
  const hadWarmup = group.entries.some((e) => e.set.kind === 'warmup');

  const planned: PlannedSet[] = [
    ...(hadWarmup ? buildWarmups(exercise, suggestion.weight, settings.unit) : []),
    ...Array.from({ length: Math.max(1, hardCount) }, () => ({
      kind: 'hard' as const,
      reps: suggestion.reps,
      weight: suggestion.weight,
    })),
  ];

  const replacements: SetLog[] = planned.map((p) => ({
    id: uid(),
    exerciseSlug: toSlug,
    order: 0,
    kind: p.kind,
    targetReps: p.reps,
    targetWeight: p.weight,
    reps: p.reps,
    weight: p.weight,
    unit: settings.unit,
    completed: false,
    completedAt: null,
  }));

  const doomed = new Set(group.entries.map((e) => e.set.id));
  const insertAt = Math.min(...group.entries.map((e) => e.index));
  const kept = session.sets.filter((s) => !doomed.has(s.id));
  const head = kept.slice(0, insertAt);
  const tail = kept.slice(insertAt);

  return [...head, ...replacements, ...tail].map((s, i) => ({ ...s, order: i }));
}

/**
 * Carry a value the user just typed forward to the not-yet-done sets of the
 * same exercise, so a correction only has to be made once.
 */
export function propagateEdit(
  sets: SetLog[],
  fromIndex: number,
  patch: Partial<Pick<SetLog, 'reps' | 'weight'>>,
): SetLog[] {
  const source = sets[fromIndex];
  if (!source) return sets;
  return sets.map((set, i) => {
    if (i === fromIndex) return { ...set, ...patch };
    if (i < fromIndex) return set;
    if (set.exerciseSlug !== source.exerciseSlug) return set;
    if (set.kind !== source.kind) return set;
    if (set.completed) return set;
    return { ...set, ...patch };
  });
}

/**
 * Re-derive the warm-up ramp once the working weight is known. Without this the
 * first ever session of a lift shows blank warm-up sets, because there was no
 * history to build the percentages from when the workout was planned.
 */
export function recomputeWarmups(
  sets: SetLog[],
  exerciseSlug: string,
  workingWeight: number | null,
  unit: Unit,
): SetLog[] {
  const exercise = getExercise(exerciseSlug);
  const ramp = buildWarmups(exercise, workingWeight, unit);

  let seen = 0;
  return sets.map((set) => {
    if (set.exerciseSlug !== exerciseSlug || set.kind !== 'warmup') return set;
    const planned = ramp[seen];
    seen += 1;
    if (!planned || set.completed) return set;
    return { ...set, weight: planned.weight, targetWeight: planned.weight };
  });
}

/**
 * After a hard set is logged, adjust the remaining sets of that exercise: if
 * the top of the range was hit, the next set goes up in weight and back to the
 * bottom of the range.
 */
export function applyProgressionWithinSession(
  sets: SetLog[],
  completedIndex: number,
  unit: Unit,
  range?: RepRange,
): SetLog[] {
  const done = sets[completedIndex];
  if (!done || done.kind !== 'hard' || done.reps == null) return sets;

  const exercise = getExercise(done.exerciseSlug);
  const [min, max] = range ?? exercise.repRange;
  const hitTop = done.reps >= max;

  let nextWeight = done.weight;
  let nextReps = done.reps;

  if (hitTop && done.weight != null && usesWeight(exercise.load)) {
    const step = progressionStep(exercise.load, unit);
    nextWeight = roundToIncrement(done.weight + step, increment(exercise.load, unit));
    nextReps = min;
  }

  return sets.map((set, i) => {
    if (i <= completedIndex) return set;
    if (set.exerciseSlug !== done.exerciseSlug) return set;
    if (set.kind !== 'hard' || set.completed) return set;
    return { ...set, reps: nextReps, weight: nextWeight };
  });
}

/**
 * Fold a finished session into the rolling per-exercise memory. Deload work is
 * logged but deliberately does not move the needle.
 */
export function updateExerciseStates(
  session: Session,
  states: Record<string, ExerciseState>,
): Record<string, ExerciseState> {
  if (session.isDeload) return states;

  const next = { ...states };
  const now = new Date().toISOString();

  for (const set of session.sets) {
    if (!set.completed || set.kind !== 'hard' || set.reps == null) continue;

    const key = stateKey(set.exerciseSlug, sessionRange(session, set.exerciseSlug));
    const previous = next[key];
    const e1rm =
      set.weight != null && set.weight > 0 ? set.weight * (1 + set.reps / 30) : null;
    const previousBest =
      previous?.bestE1rm != null
        ? convertWeight(previous.bestE1rm, previous.unit, set.unit)
        : null;

    next[key] = {
      slug: key,
      // Later sets overwrite earlier ones, so the last thing the user selected
      // is what seeds the next workout.
      lastWeight: set.weight,
      lastReps: set.reps,
      unit: set.unit,
      bestE1rm:
        e1rm == null
          ? previousBest
          : previousBest == null
            ? e1rm
            : Math.max(previousBest, e1rm),
      updatedAt: now,
    };
  }

  return next;
}

// ---------------------------------------------------------------------------
// Program position
// ---------------------------------------------------------------------------

export function advanceProgress(progress: Progress, routine: Routine): Progress {
  const now = new Date().toISOString();
  if (progress.week < routine.deloadWeek) {
    return { ...progress, week: progress.week + 1, updatedAt: now };
  }
  // Deload finished: on to the next phase, or a fresh pass through the program.
  if (progress.phase < routine.phases) {
    return { ...progress, phase: progress.phase + 1, week: 1, updatedAt: now };
  }
  return { block: progress.block + 1, phase: 1, week: 1, updatedAt: now };
}

export function rewindProgress(progress: Progress, routine: Routine): Progress {
  const now = new Date().toISOString();
  if (progress.week > 1) return { ...progress, week: progress.week - 1, updatedAt: now };
  if (progress.phase > 1) {
    return { ...progress, phase: progress.phase - 1, week: routine.deloadWeek, updatedAt: now };
  }
  if (progress.block > 1) {
    return {
      block: progress.block - 1,
      phase: routine.phases,
      week: routine.deloadWeek,
      updatedAt: now,
    };
  }
  return progress;
}

/** Workout indexes already completed in the routine's current phase + week. */
export function completedWorkoutIndexes(
  sessions: Session[],
  progress: Progress,
  routine: Routine,
): Set<number> {
  const done = new Set<number>();
  for (const session of sessions) {
    if (!session.completedAt) continue;
    if (routineIdOf(session) !== routine.id) continue;
    if (
      session.block === progress.block &&
      session.phase === progress.phase &&
      session.week === progress.week
    ) {
      done.add(session.workoutIndex);
    }
  }
  return done;
}

/** The next workout to do: the first one this week that has not been logged. */
export function nextWorkout(
  sessions: Session[],
  progress: Progress,
  routine: Routine,
): Workout | undefined {
  const workouts = routine.workoutsFor(progress.phase, progress.week);
  const done = completedWorkoutIndexes(sessions, progress, routine);
  return workouts.find((w) => !done.has(w.index)) ?? workouts[0];
}

export function isWeekComplete(sessions: Session[], progress: Progress, routine: Routine): boolean {
  const workouts = routine.workoutsFor(progress.phase, progress.week);
  const done = completedWorkoutIndexes(sessions, progress, routine);
  return workouts.every((w) => done.has(w.index));
}

/** 0–1 progress through one full pass of the routine. */
export function blockProgress(progress: Progress, routine: Routine): number {
  const completed = (progress.phase - 1) * routine.deloadWeek + (progress.week - 1);
  return completed / (routine.phases * routine.deloadWeek);
}

/**
 * A workout that was opened and walked away from: still unfinished, with not a
 * single set logged. These carry nothing worth keeping, and before the Today
 * screen stopped minting them they accumulated every time a finished workout
 * was tapped.
 */
export function isAbandoned(session: Session): boolean {
  return !session.completedAt && !session.sets.some((s) => s.completed);
}

export function sessionVolume(session: Session): number {
  return session.sets.reduce((total, set) => {
    if (!set.completed || set.kind !== 'hard') return total;
    if (set.weight == null || set.reps == null) return total;
    return total + set.weight * set.reps;
  }, 0);
}

export function sessionDurationSeconds(session: Session): number {
  if (!session.completedAt) return 0;
  return (
    (new Date(session.completedAt).getTime() - new Date(session.startedAt).getTime()) / 1000
  );
}

export function completedHardSets(session: Session): number {
  return session.sets.filter((s) => s.completed && s.kind === 'hard').length;
}
