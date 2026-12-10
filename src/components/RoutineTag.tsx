import { ROUTINES } from '../data/routines';
import type { RoutineId } from '../data/types';

/**
 * A routine's badge in its own colour, whatever routine is active — so a mixed
 * history still reads at a glance.
 */
export function RoutineTag({ id }: { id: RoutineId }) {
  return (
    <span className={`routine-tag routine-tag--${id}`}>{ROUTINES[id].tag}</span>
  );
}
