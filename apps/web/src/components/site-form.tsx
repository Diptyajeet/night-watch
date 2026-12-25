'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { send } from '@/lib/send';
import type { SiteSettings } from '@/lib/types';

function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string | undefined; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="font-medium">{label}</span>
      {hint && <span className="block text-sm text-faint">{hint}</span>}
      <span className="mt-1 block">{children}</span>
      {error && <span role="alert" className="block text-bad">{error}</span>}
    </label>
  );
}

const Tick = ({ name, checked, children }: { name: string; checked: boolean; children: React.ReactNode }) => (
  <label className="flex min-h-11 items-center gap-3"><input type="checkbox" name={name} defaultChecked={checked} /><span>{children}</span></label>
);

/** Adds a site, or changes one when `site` is given. */
export function SiteForm({ site }: { site?: SiteSettings }) {
  const router = useRouter();
  const [state, setState] = useState<{ busy?: boolean; note?: string; fields: Record<string, string> }>({ fields: {} });

  async function save(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? '');
    const seconds = (name: string) => Math.round(Number(text(name)) * 1000);
    setState({ busy: true, fields: {} });
    const result = await send(site ? 'PATCH' : 'POST', site ? `/sites/${site.id}` : '/sites', {
      name: text('name'), url: text('url'), intervalMinutes: Number(text('intervalMinutes')), timeoutMs: seconds('timeout'), slowMs: seconds('slow'),
      requiredText: text('requiredText'), sleeps: form.has('sleeps'), onStatusPage: form.has('onStatusPage'),
    });
    if (!result.ok) return setState({ note: result.message, fields: result.fields });
    setState({ note: 'Saved.', fields: {} });
    if (!site) router.push(`/sites/${String(result.data.id)}`);
    router.refresh();
  }

  const { fields } = state;
  return (
    <form onSubmit={save} className="max-w-xl space-y-5" noValidate>
      <Field label="Name" error={fields.name}><input name="name" defaultValue={site?.name} autoComplete="off" aria-invalid={Boolean(fields.name)} /></Field>
      <Field label="Address" error={fields.url}><input name="url" type="url" defaultValue={site?.url} placeholder="https://" autoComplete="off" aria-invalid={Boolean(fields.url)} /></Field>
      <Field label="Check" error={fields.intervalMinutes}>
        <select name="intervalMinutes" defaultValue={site?.intervalMinutes ?? 5}>
          <option value={5}>Every 5 minutes</option>
          <option value={15}>Every 15 minutes</option>
          <option value={60}>Every hour</option>
          <option value={1440}>Once a day</option>
        </select>
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Give up after (seconds)" error={fields.timeoutMs}><input name="timeout" type="number" min="1" max="120" step="1" defaultValue={(site?.timeoutMs ?? 10_000) / 1000} /></Field>
        <Field label="Call it slow above (seconds)" error={fields.slowMs}><input name="slow" type="number" min="0.05" max="120" step="0.05" defaultValue={(site?.slowMs ?? 3000) / 1000} /></Field>
      </div>
      <Field label="Text the page must contain" hint="Optional. Catches a broken page that still answers 200 OK." error={fields.requiredText}>
        <input name="requiredText" defaultValue={site?.requiredText ?? ''} autoComplete="off" />
      </Field>
      <div>
        <Tick name="sleeps" checked={site?.sleeps ?? false}>Its free host puts it to sleep, so a slow first answer is normal</Tick>
        <Tick name="onStatusPage" checked={site?.onStatusPage ?? true}>Show it on the public status page</Tick>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <button className="btn btn-main" disabled={state.busy}>{site ? 'Save changes' : 'Add site'}</button>
        <span role="status" className={Object.keys(fields).length ? 'text-bad' : 'text-faint'}>{state.note}</span>
      </div>
    </form>
  );
}
