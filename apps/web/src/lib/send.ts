export type Sent = { ok: true; data: Record<string, unknown> } | { ok: false; message: string; fields: Record<string, string> };

/** Sends a change from the browser. Never throws: the caller shows `message`. */
export async function send(method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<Sent> {
  try {
    const response = await fetch(`/api${path}`, {
      method,
      ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    });
    const data = (await response.json()) as Record<string, unknown> & { error?: { message: string; fields?: Record<string, string> } };
    if (response.ok) return { ok: true, data };
    return { ok: false, message: data.error?.message ?? 'That did not work', fields: data.error?.fields ?? {} };
  } catch {
    return { ok: false, message: 'Night Watch could not be reached. Nothing was changed.', fields: {} };
  }
}
