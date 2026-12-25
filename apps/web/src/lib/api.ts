import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import type { Answer, GetPath } from './types';

export const API = process.env.API_URL ?? 'http://localhost:4100';

/** Reads from the API while the page is being made. `params` fills in `{id}`. */
export async function load<P extends GetPath>(path: P, params: { id?: string; query?: string } = {}): Promise<Answer<P>> {
  const id = params.id ?? '';
  if (id && !/^\d+$/.test(id)) notFound();
  const response = await fetch(`${API}${path.replace('{id}', id)}${params.query ? `?${params.query}` : ''}`, {
    headers: { cookie: (await cookies()).toString() },
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
  });
  if (response.status === 401) redirect('/sign-in');
  if (response.status === 404) notFound();
  if (!response.ok) throw new Error(`The API answered ${response.status}`);
  return (await response.json()) as Answer<P>;
}
