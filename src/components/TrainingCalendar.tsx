import { useMemo, useState } from 'react';
import { routineOf } from '../data/routines';
import type { Session } from '../data/types';
import { IconChevronLeft, IconChevronRight } from './Icons';

/** Local calendar day of a date, as YYYY-MM-DD. */
function dayKey(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

function sessionDate(session: Session): Date {
  return new Date(session.completedAt ?? session.startedAt);
}

/** Months since year 0, so months can be compared and stepped as integers. */
function monthIndex(d: Date): number {
  return d.getFullYear() * 12 + d.getMonth();
}

/** 2024-01-01 was a Monday: weekday initials in the user's language, Monday first. */
const WEEKDAYS = Array.from({ length: 7 }, (_, i) =>
  new Date(2024, 0, 1 + i).toLocaleDateString(undefined, { weekday: 'narrow' }),
);

type Cell =
  | { kind: 'blank' }
  | { kind: 'trained'; day: number; session: Session; count: number; label: string }
  | { kind: 'rest' | 'today' | 'future'; day: number };

/**
 * A month of coloured squares: one per day, filled in the routine's colour on
 * days with a finished workout. Tapping one opens that workout; on a day with
 * two, it opens the later one (both stay in the list below).
 */
export function TrainingCalendar({
  sessions,
  onOpen,
}: {
  sessions: Session[];
  onOpen: (session: Session) => void;
}) {
  const now = new Date();
  const currentMonth = monthIndex(now);
  const todayKey = dayKey(now);

  const { byDay, firstMonth } = useMemo(() => {
    const map = new Map<string, Session[]>();
    let first = currentMonth;
    for (const session of sessions) {
      const date = sessionDate(session);
      first = Math.min(first, monthIndex(date));
      const key = dayKey(date);
      const list = map.get(key) ?? [];
      list.push(session);
      map.set(key, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => sessionDate(b).getTime() - sessionDate(a).getTime());
    }
    return { byDay: map, firstMonth: first };
  }, [sessions, currentMonth]);

  const [shown, setShown] = useState(currentMonth);
  const year = Math.floor(shown / 12);
  const month = shown % 12;

  const { cells, trained } = useMemo(() => {
    const out: Cell[] = [];
    const lead = (new Date(year, month, 1).getDay() + 6) % 7;
    for (let i = 0; i < lead; i++) out.push({ kind: 'blank' });

    let count = 0;
    const days = new Date(year, month + 1, 0).getDate();
    for (let day = 1; day <= days; day++) {
      const date = new Date(year, month, day);
      const key = dayKey(date);
      const list = byDay.get(key);
      if (list) {
        count += list.length;
        const label = date.toLocaleDateString(undefined, {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
        });
        out.push({
          kind: 'trained',
          day,
          session: list[0],
          count: list.length,
          label: `${label}: ${list.map((s) => s.workoutName).join(', ')}`,
        });
      } else if (key === todayKey) {
        out.push({ kind: 'today', day });
      } else {
        out.push({ kind: key < todayKey ? 'rest' : 'future', day });
      }
    }
    while (out.length % 7) out.push({ kind: 'blank' });
    return { cells: out, trained: count };
  }, [byDay, year, month, todayKey]);

  const title = new Date(year, month, 1).toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
  });

  return (
    <section className="cal" aria-label="Training calendar">
      <div className="cal-head">
        <button
          type="button"
          className="cal-nav"
          aria-label="Previous month"
          disabled={shown <= firstMonth}
          onClick={() => setShown(shown - 1)}
        >
          <IconChevronLeft />
        </button>
        <div className="cal-title">
          <div className="cal-month">{title}</div>
          <div className="cal-summary">
            {trained === 0 ? 'No workouts' : `${trained} workout${trained === 1 ? '' : 's'}`}
          </div>
        </div>
        <button
          type="button"
          className="cal-nav"
          aria-label="Next month"
          disabled={shown >= currentMonth}
          onClick={() => setShown(shown + 1)}
        >
          <IconChevronRight />
        </button>
      </div>

      <div className="cal-grid cal-weekdays" aria-hidden="true">
        {WEEKDAYS.map((d, i) => (
          <span key={i}>{d}</span>
        ))}
      </div>

      <div className="cal-grid">
        {cells.map((cell, i) => {
          if (cell.kind === 'blank') return <span key={i} />;
          if (cell.kind !== 'trained') {
            return (
              <span key={i} className={`cal-day cal-day--${cell.kind}`}>
                {cell.day}
              </span>
            );
          }
          const routine = routineOf(cell.session).id;
          return (
            <button
              key={i}
              type="button"
              className={`cal-day cal-day--trained cal-day--${routine}${
                cell.session.isDeload ? ' cal-day--deload' : ''
              }`}
              aria-label={cell.label}
              onClick={() => onOpen(cell.session)}
            >
              {cell.day}
              {cell.count > 1 && <span className="cal-multi" aria-hidden="true" />}
            </button>
          );
        })}
      </div>

      <div className="cal-legend">
        <span>
          <i className="cal-swatch cal-day--bls" />
          BLS
        </span>
        <span>
          <i className="cal-swatch cal-day--ppl" />
          Hybrid
        </span>
        <span>
          <i className="cal-swatch cal-swatch--deload" />
          Deload
        </span>
        <span>
          <i className="cal-swatch cal-swatch--rest" />
          Rest
        </span>
      </div>
    </section>
  );
}
