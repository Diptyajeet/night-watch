import type { SiteState } from '@nw/core';

type Look = { word: string; colour: string; mark: React.ReactNode };

const LOOKS: Record<SiteState | 'unknown', Look> = {
  up: { word: 'Up', colour: 'text-good', mark: <path d="M3 8.5 6.5 12 13 4.5" /> },
  slow: { word: 'Slow', colour: 'text-warn', mark: <><circle cx="8" cy="8" r="6" /><path d="M8 4.5V8l2.5 1.5" /></> },
  asleep: { word: 'Asleep', colour: 'text-calm', mark: <path d="M13 9.5A5.5 5.5 0 0 1 6.5 3a5.5 5.5 0 1 0 6.5 6.5Z" /> },
  failing: { word: 'Not sure', colour: 'text-warn', mark: <><path d="M8 2 14.5 13.5h-13Z" /><path d="M8 6.5v3M8 11.6v.1" /></> },
  down: { word: 'Down', colour: 'text-bad', mark: <path d="m3.5 3.5 9 9m0-9-9 9" strokeWidth="2.6" /> },
  paused: { word: 'Paused', colour: 'text-calm', mark: <path d="M5.5 3.5v9m5-9v9" /> },
  waiting: { word: 'Waiting', colour: 'text-faint', mark: <path d="M3 8h.1M8 8h.1M13 8h.1" strokeWidth="2.6" /> },
  unknown: { word: 'Checker problem', colour: 'text-faint', mark: <path d="M3 8h10" /> },
};

export function StateMark({ state, label }: { state: keyof typeof LOOKS; label?: string }) {
  const { word, colour, mark } = LOOKS[state];
  return (
    <span className={`inline-flex items-center gap-2 align-bottom font-medium whitespace-nowrap ${colour}`}>
      <svg viewBox="0 0 16 16" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {mark}
      </svg>
      {label ?? word}
    </span>
  );
}
