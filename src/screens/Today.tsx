import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { IconChevronRight, IconCheck, IconFlame } from '../components/Icons';
import { Sheet } from '../components/Sheet';
import { RoutineTag } from '../components/RoutineTag';
import { getExercise } from '../data/exercises';
import { ROUTINE_LIST, routineIdOf } from '../data/routines';
import type { Workout } from '../data/types';
import { relativeDay } from '../lib/format';
import {
  advanceProgress,
  completedWorkoutIndexes,
  createSession,
  isWeekComplete,
  nextWorkout,
  resolveSlot,
  stateFor,
} from '../lib/progression';
import { useStore } from '../state/StoreContext';

export function Today() {
  const navigate = useNavigate();
  const {
    data: { sessions, settings, exerciseStates },
    routine,
    progressFor,
    activeSessionId,
    upsertSession,
    removeSession,
    setActiveSession,
    setProgress,
    setActiveRoutine,
    syncStatus,
  } = useStore();

  const [confirmAdvance, setConfirmAdvance] = useState(false);

  const progress = progressFor(routine.id);
  const deload = progress.week === routine.deloadWeek;
  const workouts = routine.workoutsFor(progress.phase, progress.week);
  const done = completedWorkoutIndexes(sessions, progress, routine);
  const suggested = nextWorkout(sessions, progress, routine);
  const weekDone = isWeekComplete(sessions, progress, routine);
  const periodLabel = routine.periodLabel;

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId && !s.completedAt),
    [sessions, activeSessionId],
  );

  // The last workout of *this* routine: what you come back to after a switch.
  const lastSession = useMemo(
    () =>
      sessions
        .filter((s) => s.completedAt && routineIdOf(s) === routine.id)
        .sort(
          (a, b) =>
            new Date(b.completedAt ?? 0).getTime() - new Date(a.completedAt ?? 0).getTime(),
        )[0],
    [sessions, routine.id],
  );

  const start = (workout: Workout) => {
    const forThisSlot = (s: (typeof sessions)[number]) =>
      routineIdOf(s) === routine.id &&
      s.block === progress.block &&
      s.phase === progress.phase &&
      s.week === progress.week &&
      s.workoutIndex === workout.index;

    // Already done this week: show what was logged rather than opening a second
    // session for it. Minting one and backing out is what used to leave an
    // empty session behind, which the next tap then resumed with a days-old
    // timer running.
    const done = sessions.find((s) => s.completedAt && forThisSlot(s));
    if (done) {
      navigate(`/history/${done.id}`);
      return;
    }

    const existing = sessions.find((s) => !s.completedAt && forThisSlot(s));

    // Resume a workout genuinely in progress. One with nothing logged that was
    // started on an earlier day is abandoned, not paused: drop it so the timer
    // and the suggestions both start from today.
    if (existing) {
      const startedToday =
        new Date(existing.startedAt).toDateString() === new Date().toDateString();
      if (startedToday || existing.sets.some((s) => s.completed)) {
        setActiveSession(existing.id);
        navigate(`/session/${existing.id}`);
        return;
      }
      removeSession(existing.id);
    }

    const session = createSession(routine, progress, workout, exerciseStates, settings);
    upsertSession(session);
    setActiveSession(session.id);
    navigate(`/session/${session.id}`);
  };

  const advance = () => {
    setProgress(advanceProgress(progress, routine), routine.id);
    setConfirmAdvance(false);
  };

  const nextPeriod = advanceProgress(progress, routine);

  return (
    <div className="screen">
      <header className="screen-head">
        <div>
          <h1 className="screen-title">Today</h1>
          <p className="screen-sub">
            {routine.name} · {periodLabel(progress.phase, progress.week)}
            {progress.block > 1 ? ` · ${routine.passLabel} ${progress.block}` : ''}
          </p>
        </div>
        <SyncPill status={syncStatus} />
      </header>

      <div className="routine-switch" role="tablist" aria-label="Routine">
        {ROUTINE_LIST.map((r) => {
          const p = progressFor(r.id);
          const selected = r.id === routine.id;
          return (
            <button
              key={r.id}
              type="button"
              role="tab"
              aria-selected={selected}
              className={`routine-option routine-option--${r.id}${
                selected ? ' routine-option--on' : ''
              }`}
              onClick={() => setActiveRoutine(r.id)}
            >
              <span className="routine-option-tag">{r.tag}</span>
              <span className="routine-option-name">{r.name}</span>
              <span className="routine-option-where">
                {r.periodLabel(p.phase, p.week)}
                {p.block > 1 ? ` · ${r.passLabel} ${p.block}` : ''}
              </span>
            </button>
          );
        })}
      </div>

      {activeSession ? (
        <button
          type="button"
          className="banner banner--accent"
          style={{ width: '100%', textAlign: 'left', marginBottom: 14 }}
          onClick={() => navigate(`/session/${activeSession.id}`)}
        >
          <IconFlame />
          <div style={{ flex: 1 }}>
            <strong>Workout in progress</strong>
            <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>
              <RoutineTag id={routineIdOf(activeSession)} /> {activeSession.workoutName} ·
              started {relativeDay(activeSession.startedAt)}
            </div>
          </div>
          <IconChevronRight />
        </button>
      ) : null}

      {suggested ? (
        <section className={deload ? 'hero hero--deload' : 'hero'}>
          <div className="hero-eyebrow">
            {deload ? 'Deload week' : `Workout ${suggested.index} of ${workouts.length}`}
          </div>
          <h2 className="hero-title">{suggested.name}</h2>
          <p className="hero-meta">
            {suggested.slots.length} exercises ·{' '}
            {deload
              ? routine.deloadNote
              : `${suggested.slots.reduce((n, s) => n + s.sets, 0)} hard sets`}
          </p>

          <ul className="hero-list">
            {suggested.slots.map((slot, i) => {
              const slug = resolveSlot(suggested.id, i, slot.slug, settings.substitutions);
              const exercise = getExercise(slug);
              const range =
                slug === slot.slug ? (slot.repRange ?? exercise.repRange) : exercise.repRange;
              const state = stateFor(exerciseStates, slug, range);
              return (
                <li key={`${slot.slug}-${i}`}>
                  <strong>{exercise.name}</strong>
                  <span className="num">
                    {slot.sets}×{range[0]}–{range[1]}
                    {state?.lastWeight ? ` · ${state.lastWeight} ${state.unit}` : ''}
                  </span>
                </li>
              );
            })}
          </ul>

          <button
            type="button"
            className={`btn btn--block ${deload ? 'btn--deload' : 'btn--primary'}`}
            onClick={() => start(suggested)}
          >
            Start workout
          </button>

          <div className="week-strip">
            {workouts.map((w) => (
              <div
                key={w.id}
                className={[
                  'week-pip',
                  deload ? 'week-pip--deload' : '',
                  done.has(w.index) ? 'week-pip--done' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              />
            ))}
          </div>
        </section>
      ) : null}

      {weekDone ? (
        <div className="banner banner--accent" style={{ marginTop: 14 }}>
          <div style={{ flex: 1 }}>
            <strong>{deload ? 'Deload done.' : 'Week complete.'}</strong>{' '}
            Next up: {periodLabel(nextPeriod.phase, nextPeriod.week)}.
          </div>
          <button type="button" className="btn btn--sm btn--primary" onClick={advance}>
            Advance
          </button>
        </div>
      ) : null}

      <h3 className="section-title">
        {deload ? 'Deload week' : `Week ${progress.week} of ${routine.deloadWeek - 1}`}
      </h3>
      <div className="stack">
        {workouts.map((w) => {
          const isDone = done.has(w.index);
          const isNext = suggested?.index === w.index && !isDone;
          return (
            <button
              key={w.id}
              type="button"
              className={[
                'workout-row',
                isDone ? 'workout-row--done' : '',
                isNext ? 'workout-row--next' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              onClick={() => start(w)}
            >
              <span className="workout-index">
                {isDone ? <IconCheck /> : w.index}
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span className="workout-name">{w.name}</span>
                <span className="workout-sub" style={{ display: 'block' }}>
                  {w.slots
                    .map((s, i) =>
                      getExercise(
                        resolveSlot(w.id, i, s.slug, settings.substitutions),
                      ).name.split(' (')[0],
                    )
                    .join(' · ')}
                </span>
              </span>
              <IconChevronRight />
            </button>
          );
        })}
      </div>

      <h3 className="section-title">Program</h3>
      <div className="card">
        <div className="row-between">
          <div>
            <div className="setting-label">
              {routine.phases > 1
                ? `Phase ${progress.phase} of ${routine.phases}`
                : `${routine.passLabel} ${progress.block}`}
            </div>
            <div className="setting-help">{routine.structure}</div>
          </div>
          <button
            type="button"
            className="btn btn--sm btn--ghost"
            onClick={() => setConfirmAdvance(true)}
          >
            Jump ahead
          </button>
        </div>
        {lastSession ? (
          <div className="setting-help" style={{ marginTop: 12 }}>
            Last {routine.tag} workout: {lastSession.workoutName} ·{' '}
            {relativeDay(lastSession.completedAt ?? lastSession.startedAt)}
          </div>
        ) : null}
      </div>

      <Sheet
        open={confirmAdvance}
        onClose={() => setConfirmAdvance(false)}
        title="Move to the next week?"
      >
        <p className="sheet-text">
          You are on {periodLabel(progress.phase, progress.week)}. Advancing takes you to{' '}
          {periodLabel(nextPeriod.phase, nextPeriod.week)}. Anything you have already logged stays
          in your history.
        </p>
        <div className="stack">
          <button type="button" className="btn btn--primary btn--block" onClick={advance}>
            Advance to {periodLabel(nextPeriod.phase, nextPeriod.week)}
          </button>
          <button
            type="button"
            className="btn btn--ghost btn--block"
            onClick={() => setConfirmAdvance(false)}
          >
            Cancel
          </button>
        </div>
      </Sheet>
    </div>
  );
}

function SyncPill({ status }: { status: string }) {
  const label: Record<string, string> = {
    off: 'On device',
    'signed-out': 'Not synced',
    syncing: 'Syncing',
    synced: 'Synced',
    offline: 'Offline',
    error: 'Sync error',
  };
  const dot =
    status === 'synced'
      ? 'sync-dot sync-dot--synced'
      : status === 'syncing'
        ? 'sync-dot sync-dot--syncing'
        : status === 'error'
          ? 'sync-dot sync-dot--error'
          : 'sync-dot';

  return (
    <span className="chip" style={{ marginTop: 6 }}>
      <span className={dot} />
      {label[status] ?? status}
    </span>
  );
}
