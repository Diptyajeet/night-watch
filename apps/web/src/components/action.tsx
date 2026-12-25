'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { send } from '@/lib/send';

interface Props {
  method: 'POST' | 'PATCH' | 'DELETE';
  path: string;
  body?: unknown;
  children: React.ReactNode;
  /** Asks this question first, for things that cannot be undone. */
  confirm?: string;
  done?: string;
  goTo?: string;
  className?: string;
}

/** A button that makes one change, says how it went, and then shows fresh data. */
export function Action({ method, path, body, children, confirm, done, goTo, className = 'btn' }: Props) {
  const router = useRouter();
  const [state, setState] = useState<{ busy?: boolean; note?: string; bad?: boolean }>({});
  const act = async () => {
    if (confirm && !window.confirm(confirm)) return;
    setState({ busy: true });
    const result = await send(method, path, body);
    setState(result.ok ? { ...(done ? { note: done } : {}) } : { note: result.message, bad: true });
    if (!result.ok) return;
    if (goTo) router.push(goTo);
    router.refresh();
  };
  return (
    <span className="inline-flex flex-wrap items-center gap-3">
      <button type="button" onClick={act} disabled={state.busy} className={className}>
        {children}
      </button>
      <span role="status" className={state.bad ? 'text-bad' : 'text-faint'}>
        {state.note}
      </span>
    </span>
  );
}
