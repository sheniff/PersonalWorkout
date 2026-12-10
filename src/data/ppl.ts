import type { ProgramSlot, Workout } from './types';

/**
 * Hybrid Calisthenics: the hybrid Push/Pull/Legs routine, transcribed from
 * PUSH_PULL_LEGS.pdf. Its internal id stays `ppl`, as stored workouts use it.
 *
 * Structure: eight training weeks of six workouts, then a deload week. Weeks
 * 1–4 share one exercise selection (block A) and weeks 5–8 another (block B);
 * within a block the sets and rep ranges still change from week to week, so
 * every week is written out exactly as the PDF has it. The deload repeats the
 * block A exercises at two sets each.
 *
 * Workout ids are shared by every week of a block (`ppl-a-d3` is Legs #1 in
 * weeks 1–4), which is what lets an exercise swap stick to its slot for the
 * rest of the block.
 */

export const PPL_TRAINING_WEEKS = 8;
export const PPL_DELOAD_WEEK = PPL_TRAINING_WEEKS + 1; // week 9

/** Rest column of the PDF, in minutes, as seconds at the middle of the range. */
const REST: Record<string, number> = { '2': 120, '2-3': 150, '3-4': 210 };

/** One row of the PDF: exercise, sets, rep range, rest. */
type Row = [slug: string, sets: number, min: number, max: number, rest: keyof typeof REST];

const DAY_NAMES = ['Pull #1', 'Push #1', 'Legs #1', 'Pull #2', 'Push #2', 'Legs #2'];

function day(prefix: string, index: number, rows: Row[]): Workout {
  return {
    id: `${prefix}-d${index}`,
    index,
    name: DAY_NAMES[index - 1],
    slots: rows.map(
      ([slug, sets, min, max, rest], i): ProgramSlot => ({
        slug,
        sets,
        repRange: [min, max],
        rest: REST[rest],
        // The first lift of the day is the heavy one: it gets the warm-up.
        warmup: i === 0,
      }),
    ),
  };
}

function week(prefix: string, days: Row[][]): Workout[] {
  return days.map((rows, i) => day(prefix, i + 1, rows));
}

// ---- Block A: weeks 1–4 ----------------------------------------------------

/** Weeks 1–4 differ only in a few set counts and ranges, passed in here. */
function blockA(opts: {
  mainSets: number;
  calfSets: number;
  legs2Squat: [number, number, number];
  hamCurl: [number, number];
}): Workout[] {
  const { mainSets: m, calfSets: c } = opts;
  const [sqSets, sqMin, sqMax] = opts.legs2Squat;
  return week('ppl-a', [
    [
      ['pull-up', m, 6, 8, '3-4'],
      ['pendlay-row', 3, 8, 10, '3-4'],
      ['dumbbell-pullover', 3, 8, 12, '2'],
      ['dumbbell-rear-lateral-raise-bent-over', 3, 15, 20, '2'],
      ['ring-pelican-curl', 3, 8, 10, '2'],
      ['dumbbell-spider-curl', 3, 10, 15, '2'],
    ],
    [
      ['overhead-press', m, 6, 8, '3-4'],
      ['dip', 3, 8, 10, '3-4'],
      ['larsen-bench-press', 3, 8, 12, '3-4'],
      ['dumbbell-chest-fly', 3, 12, 15, '2'],
      ['bodyweight-triceps-extension', 3, 10, 15, '2'],
      ['dumbbell-side-lateral-raise', 3, 12, 15, '2'],
    ],
    [
      ['barbell-squat', m, 6, 8, '3-4'],
      ['romanian-deadlift', 3, 8, 10, '3-4'],
      ['hip-thrust', 3, 10, 15, '2-3'],
      ['dumbbell-lunge-in-place', 2, 10, 15, '2-3'],
      ['nordic-curl', 3, 8, 12, '2'],
      ['band-leg-extension', 3, 12, 15, '2'],
      ['standing-calf-raise', c, 10, 12, '2'],
    ],
    [
      ['chin-up', m, 6, 8, '3-4'],
      ['bodyweight-row', 3, 8, 15, '2-3'],
      ['one-arm-dumbbell-row', 3, 12, 15, '2-3'],
      ['band-pullover', 3, 12, 15, '2'],
      ['ring-rear-delt-fly', 3, 12, 15, '2'],
      ['barbell-braced-curl', 3, 8, 12, '2'],
      ['dumbbell-hammer-curl', 3, 10, 15, '2'],
    ],
    [
      ['vertical-push-up', m, 6, 8, '3-4'],
      ['push-up', 3, 8, 12, '3-4'],
      ['incline-barbell-bench-press', 3, 8, 12, '3-4'],
      ['ring-chest-fly', 3, 12, 15, '2'],
      ['band-lateral-raise', 3, 12, 15, '2'],
      ['dumbbell-triceps-kickback', 3, 10, 12, '2'],
    ],
    [
      ['single-leg-squat', m, 6, 8, '2-3'],
      ['barbell-squat', sqSets, sqMin, sqMax, '3-4'],
      ['back-extension', 3, 10, 20, '2-3'],
      ['band-hamstring-curl', 3, opts.hamCurl[0], opts.hamCurl[1], '2'],
      ['sissy-squat', 3, 8, 12, '2'],
      ['standing-calf-raise', c, 10, 12, '2'],
    ],
  ]);
}

// ---- Block B: weeks 5–8 ----------------------------------------------------

function blockB(opts: {
  /** Sets on the first three lifts of each day; week 8 adds a fourth. */
  heavySets: number;
  /** Week 5 opens the push days and Legs #2 at 4×6–8; later weeks 3×8–12. */
  openerSets: number;
  opener: [number, number];
  chinUp: [number, number, number];
  ringCurl: [number, number];
  calfSets: [number, number];
  splitSquatSets: number;
}): Workout[] {
  const h = opts.heavySets;
  const [oMin, oMax] = opts.opener;
  const o = opts.openerSets;
  return week('ppl-b', [
    [
      ['bodyweight-pullover', h, 5, 8, '3-4'],
      ['pull-up', h, 8, 12, '3-4'],
      ['pendlay-row', h, 10, 15, '3-4'],
      ['band-rear-delt-fly', 3, 15, 20, '2'],
      ['incline-dumbbell-curl', 3, 8, 12, '2'],
      ['ring-biceps-curl', 3, opts.ringCurl[0], opts.ringCurl[1], '2'],
    ],
    [
      ['vertical-push-up', o, oMin, oMax, '3-4'],
      ['dip', h, 8, 12, '3-4'],
      ['larsen-bench-press', h, 8, 12, '3-4'],
      ['dumbbell-chest-fly', 3, 12, 15, '2'],
      ['dumbbell-skull-crusher', 3, 12, 15, '2'],
      ['lu-lateral-raise', 3, 12, 15, '2'],
    ],
    [
      ['good-morning', h, 8, 10, '3-4'],
      ['barbell-squat', h, 8, 10, '3-4'],
      ['hip-thrust', h, 10, 15, '2-3'],
      ['dumbbell-single-leg-split-squat', opts.splitSquatSets, 15, 20, '2-3'],
      ['nordic-curl', 3, 8, 12, '2'],
      ['band-leg-extension', 3, 15, 20, '2'],
      ['standing-calf-raise', opts.calfSets[0], 12, 20, '2'],
    ],
    [
      ['chin-up', opts.chinUp[0], opts.chinUp[1], opts.chinUp[2], '3-4'],
      ['one-arm-dumbbell-row', h, 12, 15, '3-4'],
      ['bodyweight-row', h, 8, 15, '2-3'],
      ['band-pullover', 3, 15, 20, '2-3'],
      ['ring-rear-delt-fly', 3, 12, 15, '2'],
      ['barbell-braced-curl', 3, 8, 12, '2'],
      ['dumbbell-hammer-curl', 3, 10, 15, '2'],
    ],
    [
      ['overhead-press', o, oMin, oMax, '3-4'],
      ['dip', h, 8, 12, '3-4'],
      ['push-up', h, 8, 12, '3-4'],
      ['bodyweight-triceps-extension', 3, 10, 15, '2'],
      ['dumbbell-side-lateral-raise', 3, 12, 15, '2'],
      ['dumbbell-triceps-kickback', 3, 12, 15, '2'],
    ],
    [
      ['single-leg-squat', o, oMin, oMax, '2-3'],
      ['barbell-squat', h, 10, 12, '3-4'],
      ['reverse-hyper', 3, 12, 15, '2-3'],
      ['bodyweight-hamstring-curl', 3, 8, 12, '2'],
      ['reverse-nordic', 3, 8, 12, '2'],
      ['standing-calf-raise', opts.calfSets[1], 12, 20, '2'],
    ],
  ]);
}

/** Every training week, index 0 = week 1. */
const TRAINING: Workout[][] = [
  blockA({ mainSets: 3, calfSets: 3, legs2Squat: [2, 12, 15], hamCurl: [12, 15] }),
  blockA({ mainSets: 3, calfSets: 3, legs2Squat: [2, 12, 15], hamCurl: [12, 15] }),
  blockA({ mainSets: 3, calfSets: 4, legs2Squat: [3, 10, 12], hamCurl: [15, 20] }),
  blockA({ mainSets: 4, calfSets: 4, legs2Squat: [3, 10, 12], hamCurl: [15, 20] }),
  blockB({
    heavySets: 3,
    openerSets: 4,
    opener: [6, 8],
    chinUp: [4, 6, 8],
    ringCurl: [12, 15],
    calfSets: [3, 3],
    splitSquatSets: 2,
  }),
  blockB({
    heavySets: 3,
    openerSets: 3,
    opener: [8, 12],
    chinUp: [3, 8, 12],
    ringCurl: [10, 15],
    calfSets: [4, 4],
    splitSquatSets: 2,
  }),
  blockB({
    heavySets: 3,
    openerSets: 3,
    opener: [8, 12],
    chinUp: [3, 8, 12],
    ringCurl: [10, 15],
    calfSets: [4, 4],
    splitSquatSets: 2,
  }),
  blockB({
    heavySets: 4,
    openerSets: 4,
    opener: [8, 12],
    chinUp: [4, 8, 12],
    ringCurl: [10, 15],
    calfSets: [4, 4],
    splitSquatSets: 3,
  }),
];

/**
 * Deload: block A's exercises and ranges at two sets each. Unlike BLS, the PDF
 * keeps the normal rep ranges here rather than dropping to triples.
 */
const DELOAD: Workout[] = blockA({
  mainSets: 2,
  calfSets: 2,
  legs2Squat: [2, 12, 15],
  hamCurl: [12, 15],
}).map((w) => ({
  ...w,
  id: w.id.replace('ppl-a', 'ppl-dl'),
  slots: w.slots.map((s) => ({ ...s, sets: 2 })),
}));

export function pplWorkoutsFor(week: number): Workout[] {
  if (week >= PPL_DELOAD_WEEK) return DELOAD;
  return TRAINING[Math.max(0, week - 1)];
}
