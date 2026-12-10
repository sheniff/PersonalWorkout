import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { IconCheck, IconChevronDown, IconClose } from '../components/Icons';
import { RestBar } from '../components/RestBar';
import { SetRow } from '../components/SetRow';
import { Sheet } from '../components/Sheet';
import { ALL_EXERCISES, MUSCLE_LABELS, getExercise } from '../data/exercises';
import { routineOf, sessionWorkout } from '../data/routines';
import type { Exercise, Settings, SetLog, Unit } from '../data/types';
import { formatDuration, uid } from '../lib/format';
import { calculatePlates, formatPlates, hasPlateLoad, platesFor } from '../lib/plates';
import {
  applyProgressionWithinSession,
  groupSets,
  previousHardSets,
  propagateEdit,
  recomputeWarmups,
  replaceExercise,
  sessionRange,
  sessionRest,
  slotKey,
  stateFor,
  updateExerciseStates,
  type SetEntry,
} from '../lib/progression';
import {
  convertWeight,
  formatWeight,
  formatWeightNumber,
  isTimed,
  usesWeight,
} from '../lib/units';
import { useStore } from '../state/StoreContext';
import { useElapsed, useRestTimer, useWakeLock } from '../state/useRestTimer';

export function Session() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const {
    data: { sessions, settings, exerciseStates },
    upsertSession,
    removeSession,
    setExerciseStates,
    setActiveSession,
    setSettings,
  } = useStore();

  const session = sessions.find((s) => s.id === id);

  const [openSlug, setOpenSlug] = useState<string | null>(null);
  const [showWarmups, setShowWarmups] = useState<Record<string, boolean>>({});
  const [finishOpen, setFinishOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [swapSlug, setSwapSlug] = useState<string | null>(null);
  const [swapQuery, setSwapQuery] = useState('');
  const [notes, setNotes] = useState('');

  const elapsed = useElapsed(session?.startedAt ?? null);
  useWakeLock(settings.keepScreenAwake && !!session && !session.completedAt);

  const onRestElapsed = useCallback(() => {
    if (navigator.vibrate) navigator.vibrate([90, 60, 90]);
  }, []);
  const rest = useRestTimer(onRestElapsed);

  // Set after a set is ticked off, so the screen follows you down the list
  // instead of leaving the next set behind the rest timer.
  const scrollPending = useRef(false);

  useEffect(() => {
    if (session) setNotes(session.notes);
  }, [session?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const groups = useMemo(() => (session ? groupSets(session) : []), [session]);

  // Last time's hard sets, per exercise in this workout.
  const previous = useMemo(() => {
    const map: Record<string, SetLog[]> = {};
    if (!session) return map;
    for (const group of groups) {
      map[group.slug] = previousHardSets(
        sessions,
        group.slug,
        session.id,
        sessionRange(session, group.slug),
      );
    }
    return map;
  }, [groups, sessions, session?.id]);

  // "Next set" follows the order shown on screen, not the array order.
  const activeIndex = useMemo(() => {
    for (const group of groups) {
      for (const entry of group.entries) {
        if (!entry.set.completed) return entry.index;
      }
    }
    return -1;
  }, [groups]);
  const activeGroup = groups.find((g) => g.entries.some((e) => e.index === activeIndex));
  const expandedSlug = openSlug ?? activeGroup?.slug ?? groups[0]?.slug ?? null;

  // Finishing an exercise slides the next one open, so the screen keeps up with
  // where you actually are without any tapping.
  useEffect(() => {
    setOpenSlug(null);
  }, [activeGroup?.slug]);

  // A finished workout belongs in history, not the live session screen — there
  // the elapsed timer would count up from the day it was done.
  useEffect(() => {
    if (session?.completedAt) navigate(`/history/${session.id}`, { replace: true });
  }, [session?.completedAt, session?.id, navigate]);

  useEffect(() => {
    if (!scrollPending.current) return;
    scrollPending.current = false;
    const id = window.requestAnimationFrame(() => {
      document
        .getElementById('active-set')
        ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
    return () => window.cancelAnimationFrame(id);
  }, [activeIndex]);

  if (!session) {
    return (
      <div className="screen">
        <div className="empty">
          <div className="empty-icon">🤔</div>
          <p>That workout is no longer here.</p>
          <button
            type="button"
            className="btn btn--ghost"
            style={{ marginTop: 16 }}
            onClick={() => navigate('/')}
          >
            Back to today
          </button>
        </div>
      </div>
    );
  }

  const totalHard = session.sets.filter((s) => s.kind === 'hard').length;
  const doneHard = session.sets.filter((s) => s.kind === 'hard' && s.completed).length;
  const allDone = session.sets.every((s) => s.completed);

  const updateSets = (sets: SetLog[]) => upsertSession({ ...session, sets });

  const editSet = (index: number, patch: Partial<Pick<SetLog, 'reps' | 'weight'>>) => {
    const target = session.sets[index];
    let sets = propagateEdit(session.sets, index, patch);

    // Setting the working weight also rebuilds the warm-up ramp underneath it.
    if (patch.weight !== undefined && target.kind === 'hard') {
      const firstHard = sets.findIndex(
        (s) => s.exerciseSlug === target.exerciseSlug && s.kind === 'hard',
      );
      if (firstHard === index) {
        sets = recomputeWarmups(sets, target.exerciseSlug, patch.weight ?? null, settings.unit);
      }
    }

    updateSets(sets);
  };

  const toggleSet = (index: number) => {
    const target = session.sets[index];
    const nowDone = !target.completed;

    let sets = session.sets.map((s, i) =>
      i === index
        ? { ...s, completed: nowDone, completedAt: nowDone ? new Date().toISOString() : null }
        : s,
    );

    if (nowDone) {
      scrollPending.current = true;
      sets = applyProgressionWithinSession(
        sets,
        index,
        settings.unit,
        sessionRange(session, target.exerciseSlug),
      );
      if (settings.autoStartRest) {
        // A program that prescribes rest per exercise (PPL) gets it; otherwise
        // the rest setting applies.
        rest.start(
          target.kind === 'hard'
            ? (sessionRest(session, target.exerciseSlug) ?? settings.restHard)
            : settings.restWarmup,
        );
      }
      if (navigator.vibrate) navigator.vibrate(14);
    }

    updateSets(sets);
  };

  const addSet = (slug: string) => {
    const entries = groups.find((g) => g.slug === slug)?.entries ?? [];
    const template = [...entries].reverse().find((e) => e.set.kind === 'hard')?.set;
    if (!template) return;
    const insertAt = entries[entries.length - 1].index + 1;
    const extra: SetLog = {
      ...template,
      id: uid(),
      order: template.order + 1,
      completed: false,
      completedAt: null,
    };
    const sets = [...session.sets];
    sets.splice(insertAt, 0, extra);
    updateSets(sets.map((s, i) => ({ ...s, order: i })));
  };

  const removeLastSet = (slug: string) => {
    const entries = groups.find((g) => g.slug === slug)?.entries ?? [];
    const last = [...entries].reverse().find((e) => e.set.kind === 'hard' && !e.set.completed);
    if (!last) return;
    const hardCount = entries.filter((e) => e.set.kind === 'hard').length;
    if (hardCount <= 1) return;
    updateSets(session.sets.filter((_, i) => i !== last.index));
  };

  /**
   * Swap the exercise in a slot. The choice is remembered against the slot, so
   * every future run of this workout plans with it until it is swapped back.
   */
  const applySwap = (toSlug: string) => {
    if (!swapSlug) return;
    const groupIndex = groups.findIndex((g) => g.slug === swapSlug);
    const workout = sessionWorkout(session);
    const slot = workout?.slots[groupIndex];

    if (toSlug !== swapSlug) {
      updateSets(replaceExercise(session, swapSlug, toSlug, exerciseStates, settings));
    }

    if (workout && slot) {
      const key = slotKey(workout.id, groupIndex);
      const next = { ...settings.substitutions };
      if (toSlug === slot.slug) delete next[key];
      else next[key] = toSlug;
      setSettings({ substitutions: next });
    }

    // Keep the slot open on the exercise that just replaced it, rather than
    // collapsing because the slug it was keyed to no longer exists.
    setOpenSlug(toSlug);
    setSwapSlug(null);
    setSwapQuery('');
  };

  const swapCandidates = useMemo(() => {
    if (!swapSlug) return [];
    const current = getExercise(swapSlug);
    const query = swapQuery.trim().toLowerCase();
    const inSession = new Set(groups.map((g) => g.slug));
    return ALL_EXERCISES.filter((e) => {
      if (e.slug !== swapSlug && inSession.has(e.slug)) return false;
      if (query) return e.name.toLowerCase().includes(query);
      return e.muscle === current.muscle;
    }).sort((a, b) => a.name.localeCompare(b.name));
  }, [swapSlug, swapQuery, groups]);

  const finish = () => {
    const completed = {
      ...session,
      notes,
      completedAt: new Date().toISOString(),
      // Sets that were never ticked are dropped: only real work is recorded.
      sets: session.sets.filter((s) => s.completed),
    };
    upsertSession(completed);
    setExerciseStates(updateExerciseStates(completed, exerciseStates));
    setActiveSession(null);
    setFinishOpen(false);
    navigate(`/history/${completed.id}`, { replace: true });
  };

  const discard = () => {
    removeSession(session.id);
    setActiveSession(null);
    setDiscardOpen(false);
    navigate('/', { replace: true });
  };

  const nextSet = activeIndex >= 0 ? session.sets[activeIndex] : null;
  const nextLabel = nextSet
    ? `${getExercise(nextSet.exerciseSlug).name} — ${
        isTimed(getExercise(nextSet.exerciseSlug).load) ? `${nextSet.reps}s` : `${nextSet.reps} reps`
      }${nextSet.weight != null ? ` @ ${formatWeight(nextSet.weight, nextSet.unit)}` : ''}`
    : null;

  return (
    <>
      <div className="session-bar">
        <button
          type="button"
          className="btn btn--icon btn--ghost"
          onClick={() => navigate('/')}
          aria-label="Back"
        >
          <IconClose />
        </button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="session-bar-title">{session.workoutName}</div>
          <div className="session-bar-sub num">
            {formatDuration(elapsed)} · {doneHard}/{totalHard} hard sets
            {session.isDeload ? ' · deload' : ''}
          </div>
        </div>
        <button
          type="button"
          className={allDone ? 'btn btn--sm btn--success' : 'btn btn--sm'}
          onClick={() => setFinishOpen(true)}
        >
          Finish
        </button>
      </div>
      <div className="session-progress">
        <span style={{ width: `${totalHard ? (doneHard / totalHard) * 100 : 0}%` }} />
      </div>

      <div
        className="screen screen--flush"
        style={{ paddingTop: 14, paddingBottom: rest.running ? 116 : undefined }}
      >
        {session.isDeload ? (
          <div className="banner banner--deload" style={{ marginBottom: 12 }}>
            Deload week — light and easy: {routineOf(session).deloadNote}. Do not push these.
          </div>
        ) : null}

        <div className="stack" style={{ gap: 12 }}>
          {groups.map((group, groupIndex) => {
            const exercise = getExercise(group.slug);
            const expanded = expandedSlug === group.slug;
            const hardEntries = group.entries.filter((e) => e.set.kind === 'hard');
            const warmEntries = group.entries.filter((e) => e.set.kind === 'warmup');
            const groupDone = group.entries.every((e) => e.set.completed);
            const doneCount = hardEntries.filter((e) => e.set.completed).length;
            const warmVisible = showWarmups[group.slug] ?? true;
            const range = sessionRange(session, group.slug);
            const state = stateFor(exerciseStates, group.slug, range);
            const restSecs = sessionRest(session, group.slug);

            return (
              <section
                key={`${group.slug}-${groupIndex}`}
                className={groupDone ? 'exercise exercise--done' : 'exercise'}
              >
                <button
                  type="button"
                  className="exercise-head"
                  onClick={() => setOpenSlug(expanded ? '' : group.slug)}
                  aria-expanded={expanded}
                >
                  <span className="exercise-badge">
                    {groupDone ? <IconCheck /> : groupIndex + 1}
                  </span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span className="exercise-title" style={{ display: 'block' }}>
                      {exercise.name}
                    </span>
                    <span className="exercise-meta" style={{ display: 'block' }}>
                      {doneCount}/{hardEntries.length} sets
                      {session.isDeload
                        ? ' · deload'
                        : ` · target ${range[0]}–${range[1]}${
                            isTimed(exercise.load) ? 's' : ' reps'
                          }`}
                      {restSecs ? ` · rest ${formatRest(restSecs)}` : ''}
                      {state?.lastWeight != null && usesWeight(exercise.load)
                        ? ` · last ${formatWeight(state.lastWeight, state.unit)}`
                        : ''}
                    </span>
                  </span>
                  <span
                    style={{
                      display: 'grid',
                      placeItems: 'center',
                      color: 'var(--text-faint)',
                      transform: expanded ? 'rotate(180deg)' : 'none',
                      transition: 'transform 0.18s ease',
                    }}
                  >
                    <IconChevronDown />
                  </span>
                </button>

                {expanded ? (
                  <div className="exercise-body">
                    {exercise.cue ? <p className="exercise-cue">{exercise.cue}</p> : null}

                    <PlateStrip
                      exercise={exercise}
                      entries={group.entries}
                      settings={settings}
                    />

                    {warmEntries.length > 0 ? (
                      <>
                        <button
                          type="button"
                          className="warmup-toggle"
                          onClick={() =>
                            setShowWarmups((prev) => ({
                              ...prev,
                              [group.slug]: !(prev[group.slug] ?? true),
                            }))
                          }
                        >
                          {warmVisible ? 'Hide' : 'Show'} warm-up ({warmEntries.length})
                        </button>
                        {warmVisible
                          ? warmEntries.map((entry, i) => (
                              <SetRow
                                key={entry.set.id}
                                set={entry.set}
                                exercise={exercise}
                                unit={settings.unit}
                                label={`W${i + 1}`}
                                active={entry.index === activeIndex}
                                showLabels={i === 0}
                                onChange={(patch) => editSet(entry.index, patch)}
                                onToggle={() => toggleSet(entry.index)}
                              />
                            ))
                          : null}
                      </>
                    ) : null}

                    {hardEntries.map((entry, i) => (
                      <SetRow
                        key={entry.set.id}
                        set={entry.set}
                        exercise={exercise}
                        unit={settings.unit}
                        label={String(i + 1)}
                        active={entry.index === activeIndex}
                        showLabels={i === 0 && (warmEntries.length === 0 || !warmVisible)}
                        previous={formatPrevious(
                          previous[group.slug]?.[i],
                          exercise,
                          settings.unit,
                        )}
                        onChange={(patch) => editSet(entry.index, patch)}
                        onToggle={() => toggleSet(entry.index)}
                      />
                    ))}

                    <div className="row" style={{ marginTop: 2, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn btn--sm btn--ghost"
                        onClick={() => addSet(group.slug)}
                      >
                        + Add set
                      </button>
                      {group.entries.every((e) => !e.set.completed) ? (
                        <button
                          type="button"
                          className="btn btn--sm btn--ghost"
                          onClick={() => {
                            setSwapSlug(group.slug);
                            setSwapQuery('');
                          }}
                        >
                          Swap
                        </button>
                      ) : null}
                      {hardEntries.length > 1 ? (
                        <button
                          type="button"
                          className="btn btn--sm btn--ghost"
                          onClick={() => removeLastSet(group.slug)}
                        >
                          − Remove
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </section>
            );
          })}
        </div>

        <div className="session-footer">
          <button
            type="button"
            className={allDone ? 'btn btn--success btn--block' : 'btn btn--primary btn--block'}
            onClick={() => setFinishOpen(true)}
          >
            Finish workout
          </button>
          <button
            type="button"
            className="btn btn--ghost btn--block"
            onClick={() => setDiscardOpen(true)}
          >
            Discard workout
          </button>
        </div>
      </div>

      {rest.running ? (
        <RestBar
          remaining={rest.remaining}
          target={rest.target}
          nextLabel={nextLabel}
          onSkip={rest.stop}
          onAdd={rest.add}
        />
      ) : null}

      <Sheet open={finishOpen} onClose={() => setFinishOpen(false)} title="Finish workout">
        <p className="sheet-text">
          {doneHard} of {totalHard} hard sets logged in {formatDuration(elapsed)}. Sets you did not
          tick off will not be saved.
        </p>
        <textarea
          className="textarea"
          placeholder="Notes — how it felt, niggles, gym was packed…"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          style={{ marginBottom: 14 }}
        />
        <div className="stack">
          <button type="button" className="btn btn--success btn--block" onClick={finish}>
            Save workout
          </button>
          <button
            type="button"
            className="btn btn--ghost btn--block"
            onClick={() => setFinishOpen(false)}
          >
            Keep going
          </button>
        </div>
      </Sheet>

      <Sheet
        open={swapSlug !== null}
        onClose={() => setSwapSlug(null)}
        title={swapSlug ? `Instead of ${getExercise(swapSlug).name}` : 'Swap exercise'}
      >
        <p className="sheet-text">
          The swap is remembered for this slot, so the workout plans with it next time too. Its
          own history and suggested weights come with it.
        </p>
        <input
          className="input"
          type="search"
          placeholder="Search all exercises…"
          value={swapQuery}
          onChange={(e) => setSwapQuery(e.target.value)}
          style={{ marginBottom: 12 }}
        />
        <div className="stack" style={{ gap: 8 }}>
          {swapCandidates.map((candidate) => {
            const state = exerciseStates[candidate.slug];
            const isCurrent = candidate.slug === swapSlug;
            const slotOriginal =
              sessionWorkout(session)?.slots[
                groups.findIndex((g) => g.slug === swapSlug)
              ]?.slug;
            return (
              <button
                key={candidate.slug}
                type="button"
                className="workout-row"
                onClick={() => applySwap(candidate.slug)}
              >
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span className="workout-name">{candidate.name}</span>
                  <span className="workout-sub" style={{ display: 'block' }}>
                    {MUSCLE_LABELS[candidate.muscle]} · {candidate.repRange[0]}–
                    {candidate.repRange[1]}
                    {isTimed(candidate.load) ? 's' : ' reps'}
                    {state?.lastWeight != null
                      ? ` · last ${formatWeight(state.lastWeight, state.unit)}`
                      : ''}
                  </span>
                </span>
                {isCurrent ? (
                  <span className="chip chip--accent">Current</span>
                ) : candidate.slug === slotOriginal ? (
                  <span className="chip">Program</span>
                ) : null}
              </button>
            );
          })}
          {swapCandidates.length === 0 ? (
            <p className="setting-help">No exercises match “{swapQuery}”.</p>
          ) : null}
        </div>
      </Sheet>

      <Sheet open={discardOpen} onClose={() => setDiscardOpen(false)} title="Discard this workout?">
        <p className="sheet-text">
          Everything logged in this session is deleted and your program position stays where it is.
        </p>
        <div className="stack">
          <button type="button" className="btn btn--danger btn--block" onClick={discard}>
            Discard
          </button>
          <button
            type="button"
            className="btn btn--ghost btn--block"
            onClick={() => setDiscardOpen(false)}
          >
            Cancel
          </button>
        </div>
      </Sheet>
    </>
  );
}

/** "3½ min", "2 min", "2½ min" — how the PDF says it. */
function formatRest(seconds: number): string {
  const minutes = seconds / 60;
  const whole = Math.floor(minutes);
  return `${whole}${minutes - whole >= 0.5 ? '½' : ''} min`;
}

/** Last time's numbers for one set, compact enough for the set-number cell. */
function formatPrevious(
  set: SetLog | undefined,
  exercise: Exercise,
  unit: Unit,
): string | undefined {
  if (!set || set.reps == null) return undefined;
  if (!usesWeight(exercise.load) || set.weight == null || set.weight === 0) {
    return `×${set.reps}`;
  }
  const weight = convertWeight(set.weight, set.unit, unit);
  return `${formatWeightNumber(weight)}×${set.reps}`;
}

/** What to put on the bar for the set you are about to do. */
function PlateStrip({
  exercise,
  entries,
  settings,
}: {
  exercise: Exercise;
  entries: SetEntry[];
  settings: Settings;
}) {
  if (!hasPlateLoad(exercise.load)) return null;

  const next = entries.find((e) => !e.set.completed) ?? entries[entries.length - 1];
  const weight = next?.set.weight;
  if (weight == null || weight <= 0) return null;

  const load = calculatePlates(weight, settings.barWeight, platesFor(settings.unit, settings));
  if (!load) {
    return (
      <p className="plate-strip">
        Below the {formatWeight(settings.barWeight, settings.unit)} bar.
      </p>
    );
  }

  return (
    <p className="plate-strip">
      <span className="plate-strip-label">Per side</span>
      <span className="num">{formatPlates(load)}</span>
      {load.shortBy > 0 ? (
        <span className="plate-strip-warn num">
          · {formatWeightNumber(load.achievable)} with your plates
        </span>
      ) : null}
    </p>
  );
}
