'use client';
import { useEffect, useRef, useState } from 'react';
import type { SpeedPoint } from '@/lib/types';
import { ms, when } from '@/lib/format';

const H = 200;
const LEFT = 52;
const BOTTOM = 26;

/** Round steps for the axis: 1, 2 or 5 times a power of ten. */
function ticks(max: number): number[] {
  const rough = max / 3;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((n) => n * power).find((n) => n >= rough)!;
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);
}

/** Average answer time as one line. Failed checks are crosses on the floor, where the line is broken. */
export function SpeedChart({ points, limitMs }: { points: SpeedPoint[]; limitMs: number }) {
  const [active, setActive] = useState<number | null>(null);
  // Drawn at its real width, so the labels stay readable on a phone.
  const [W, setWidth] = useState(720);
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!frame.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(260, Math.round(entry!.contentRect.width))));
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);
  const timed = points.filter((p) => p.averageMs !== null);
  if (!timed.length) return <p className="text-faint">No timed checks in this period.</p>;

  const marks = ticks(Math.max(...timed.map((p) => p.averageMs!), 1));
  const top = marks.at(-1)!;
  const start = Date.parse(points[0]!.at);
  const span = Math.max(1, Date.parse(points.at(-1)!.at) - start);
  const x = (p: SpeedPoint) => LEFT + ((Date.parse(p.at) - start) / span) * (W - LEFT - 8);
  const y = (value: number) => H - BOTTOM - (value / top) * (H - BOTTOM - 10);

  // A missing step is a gap in the line, not a guess drawn across it.
  const gaps = points.slice(1).map((p, i) => Date.parse(p.at) - Date.parse(points[i]!.at)).sort((a, b) => a - b);
  const usual = gaps[gaps.length >> 1] ?? 0;
  let path = '';
  points.forEach((p, i) => {
    if (p.averageMs === null) return;
    const before = points[i - 1];
    const joined = before && before.averageMs !== null && Date.parse(p.at) - Date.parse(before.at) <= usual * 2.5;
    path += `${joined ? 'L' : 'M'}${x(p).toFixed(1)},${y(p.averageMs).toFixed(1)}${joined ? '' : 'h0.01'}`;
  });

  const pick = (clientX: number, box: DOMRect) => {
    const at = ((clientX - box.left) / box.width) * W;
    let best = 0;
    points.forEach((p, i) => { if (Math.abs(x(p) - at) < Math.abs(x(points[best]!) - at)) best = i; });
    setActive(best);
  };
  const shown = active === null ? undefined : points[active];
  const say = (p: SpeedPoint) =>
    [p.averageMs === null ? null : `${ms(p.averageMs)} on average`, p.slowestMs !== null && p.slowestMs !== p.averageMs ? `slowest ${ms(p.slowestMs)}` : null, p.failed ? `${p.failed} failed` : null].filter(Boolean).join(', ');

  return (
    <div ref={frame}>
      <p className="min-h-12 sm:min-h-6 font-mono text-sm text-faint" aria-live="polite">
        {shown ? <><span className="text-ink">{when(shown.at)}</span> {say(shown)}</> : 'Point at the line, or use the arrow keys, for exact values.'}
      </p>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="mt-2 w-full touch-pan-y"
        role="img"
        aria-label={`Answer time from ${when(points[0]!.at)} to ${when(points.at(-1)!.at)}. A table with the same values follows.`}
        tabIndex={0}
        onPointerMove={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())}
        onPointerLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
        onKeyDown={(e) => {
          const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
          if (!step) return;
          e.preventDefault();
          setActive(Math.min(points.length - 1, Math.max(0, (active ?? (step > 0 ? -1 : points.length)) + step)));
        }}
      >
        {marks.map((value) => (
          <g key={value}>
            <line x1={LEFT} x2={W} y1={y(value)} y2={y(value)} stroke="var(--rule)" />
            <text x={LEFT - 8} y={y(value) + 4} textAnchor="end" fill="var(--faint)" fontSize="12" className="font-mono">{value ? ms(value) : '0'}</text>
          </g>
        ))}
        {limitMs <= top && (
          <g>
            <line x1={LEFT} x2={W} y1={y(limitMs)} y2={y(limitMs)} stroke="var(--warn)" strokeDasharray="5 5" />
            <text x={W} y={y(limitMs) - 5} textAnchor="end" fill="var(--faint)" fontSize="12">Slow above this</text>
          </g>
        )}
        <text x={LEFT} y={H - 6} fill="var(--faint)" fontSize="12" className="font-mono">{when(points[0]!.at)}</text>
        <text x={W} y={H - 6} textAnchor="end" fill="var(--faint)" fontSize="12" className="font-mono">{when(points.at(-1)!.at)}</text>
        {shown && <line x1={x(shown)} x2={x(shown)} y1={10} y2={H - BOTTOM} stroke="var(--edge)" />}
        <path d={path} fill="none" stroke="var(--line)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {points.filter((p) => p.failed).map((p) => (
          <path key={p.at} d={`M${x(p) - 4},${H - BOTTOM - 9}l8,8m0,-8l-8,8`} stroke="var(--bad)" strokeWidth="2" strokeLinecap="round" />
        ))}
        {shown && shown.averageMs !== null && <circle cx={x(shown)} cy={y(shown.averageMs)} r="5" fill="var(--line)" stroke="var(--page)" strokeWidth="2" />}
      </svg>
      <details className="mt-2">
        <summary className="min-h-11 py-2 text-faint">Show as a table</summary>
        <div className="max-h-72 overflow-auto" tabIndex={0} role="region" aria-label="Answer times">
          <table className="w-full text-left font-mono text-sm">
            <thead className="text-faint"><tr><th>Time (IST)</th><th>Average</th><th>Slowest</th><th>Failed</th></tr></thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.at} className="border-t border-rule">
                  <td>{when(p.at)}</td><td>{p.averageMs === null ? '-' : ms(p.averageMs)}</td><td>{p.slowestMs === null ? '-' : ms(p.slowestMs)}</td><td>{p.failed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
