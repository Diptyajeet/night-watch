import { addDays, dayOf, HOUR } from '@nw/core';
import { clock, day } from '@/lib/format';

export type Cell = { label: string; kind: 'up' | 'asleep' | 'part' | 'down' | 'none' };

// Height carries the meaning as well as colour: a bad cell stands taller, and no data is only a dot.
const SHAPES: Record<Cell['kind'], string> = {
  up: 'h-[55%] bg-good opacity-75',
  asleep: 'h-[55%] bg-calm opacity-75',
  part: 'h-[80%] bg-warn',
  down: 'h-full bg-bad',
  none: 'h-[3px] bg-edge opacity-60',
};

/** A row of small bars, oldest on the left. Screen readers get the summary instead of the bars. */
export function Strip({ cells, summary, from, to }: { cells: Cell[]; summary: string; from: string; to: string }) {
  return (
    <figure>
      <div role="img" aria-label={summary} className="flex h-8 items-end gap-px sm:gap-0.5">
        {cells.map((cell, i) => (
          <span key={i} title={cell.label} className="flex h-full min-w-0 flex-1 items-end">
            <span className={`w-full ${SHAPES[cell.kind]}`} />
          </span>
        ))}
      </div>
      <figcaption className="mt-1 flex justify-between font-mono text-xs text-faint">
        <span>{from}</span>
        <span>{to}</span>
      </figcaption>
    </figure>
  );
}

type Check = { at: string; outcome: 'up' | 'asleep' | 'down' | 'unknown' };

/** The last 24 hours in half-hour cells. */
export function dayCells(checks: Check[], now: Date): Cell[] {
  const start = now.getTime() - 24 * HOUR;
  return Array.from({ length: 48 }, (_, i) => {
    const from = start + (i * HOUR) / 2;
    const inside = checks.filter((c) => c.outcome !== 'unknown' && Date.parse(c.at) > from && Date.parse(c.at) <= from + HOUR / 2);
    const bad = inside.filter((c) => c.outcome === 'down').length;
    const words = !inside.length ? 'no checks' : bad ? `${bad} of ${inside.length} checks failed` : 'worked';
    const kind = !inside.length ? 'none' : bad === inside.length ? 'down' : bad ? 'part' : inside.some((c) => c.outcome === 'asleep') ? 'asleep' : 'up';
    return { label: `${clock(new Date(from))}: ${words}`, kind };
  });
}

type Day = { day: string; checks: number; down: number; asleep?: number };

/** The last 90 days, one cell each. A day without checks stays empty: it is never shown as up. */
export function monthCells(days: Day[], now: Date): Cell[] {
  const known = new Map(days.map((d) => [d.day, d]));
  const today = dayOf(now);
  return Array.from({ length: 90 }, (_, i) => {
    const date = addDays(today, i - 89);
    const found = known.get(date);
    const name = day(`${date}T06:30:00Z`);
    if (!found?.checks) return { label: `${name}: no data`, kind: 'none' };
    if (!found.down) return { label: `${name}: worked all day`, kind: found.asleep === found.checks ? 'asleep' : 'up' };
    // Half a day or more of failed checks reads as down.
    return { label: `${name}: ${found.down} of ${found.checks} checks failed`, kind: found.down * 2 >= found.checks ? 'down' : 'part' };
  });
}

export const badCells = (cells: Cell[]) => cells.filter((c) => c.kind === 'down' || c.kind === 'part').length;
