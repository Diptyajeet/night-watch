'use client';
import { useState } from 'react';
import { send } from '@/lib/send';
import type { Settings } from '@/lib/types';

export function QuietForm({ settings }: { settings: Settings }) {
  const [on, setOn] = useState(settings.quietFrom !== null);
  const [note, setNote] = useState<{ text: string; bad?: boolean }>();
  async function save(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const result = await send('PUT', '/settings', {
      quietFrom: on ? String(form.get('from')) : null, quietTo: on ? String(form.get('to')) : null, letDownThrough: !on || form.has('through'),
    });
    setNote(result.ok ? { text: 'Saved.' } : { text: result.message, bad: true });
  }
  return (
    <form onSubmit={save} className="max-w-xl space-y-4">
      <label className="flex min-h-11 items-center gap-3"><input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} /><span>Hold messages back at night, then send one summary</span></label>
      {on && (
        <>
          <div className="grid grid-cols-2 gap-5">
            <label><span className="font-medium">From (IST)</span><input name="from" type="time" required defaultValue={settings.quietFrom ?? '23:00'} /></label>
            <label><span className="font-medium">Until (IST)</span><input name="to" type="time" required defaultValue={settings.quietTo ?? '07:00'} /></label>
          </div>
          <label className="flex min-h-11 items-center gap-3"><input type="checkbox" name="through" defaultChecked={settings.letDownThrough} /><span>Still tell me when a site goes down</span></label>
        </>
      )}
      <div className="flex items-center gap-4"><button className="btn">Save quiet hours</button><span role="status" className={note?.bad ? 'text-bad' : 'text-faint'}>{note?.text}</span></div>
    </form>
  );
}
