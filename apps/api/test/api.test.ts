import { MINUTE } from '@nw/core';
import { recordCheck, schema } from '@nw/db';
import { readConfig } from '@nw/runtime';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { startApi, type Api } from './helpers.ts';

let api: Api;
beforeAll(async () => {
  api = await startApi({ ownerGithubId: '42', githubClientId: 'client', githubClientSecret: 'secret' });
  await api.signIn();
});
afterAll(() => api.stop());
afterEach(() => vi.restoreAllMocks());

describe('signing in', () => {
  it('keeps every private route closed without a session', async () => {
    const paths = Object.entries((await import('../openapi.json', { with: { type: 'json' } })).default.paths);
    let closed = 0;
    for (const [path, methods] of paths)
      for (const method of Object.keys(methods)) {
        if (/^\/(auth\/options|status|heartbeat|intake)/.test(path)) continue;
        const response = await api.raw(path.replace(/\{\w+\}/, '1'), { method: method.toUpperCase(), headers: { origin: 'http://localhost:3100' } });
        expect(response.status, `${method} ${path}`).toBe(401);
        closed++;
      }
    expect(closed).toBeGreaterThan(12);
  });

  it('refuses changes sent from another site, even with the cookie', async () => {
    const cookie = await api.signIn();
    const response = await api.raw('/alerts/test', { method: 'POST', headers: { cookie, origin: 'https://evil.example' } });
    expect(response.status).toBe(403);
  });

  it.each([[42, 'http://localhost:3100', true], [43, 'http://localhost:3100/sign-in?refused=1', false]])(
    'GitHub user %i goes to %s', async (id, target, allowed) => {
      const start = await api.raw('/auth/github');
      const state = new URL(start.headers.get('location')!).searchParams.get('state')!;
      const cookie = start.headers.get('set-cookie')!.split(';')[0]!;
      const real = globalThis.fetch;
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
        const address = String(url);
        if (address.includes('access_token')) return Response.json({ access_token: 't' });
        if (address.includes('api.github.com')) return Response.json({ id, login: 'someone' });
        return real(url, init);
      });
      const back = await api.raw(`/auth/github/callback?code=c&state=${state}`, { headers: { cookie } });
      expect(back.headers.get('location')).toBe(target);
      expect(back.headers.getSetCookie().some((c) => c.startsWith('nw_session=') && c.includes('HttpOnly'))).toBe(allowed);
    },
  );
  it('refuses a GitHub answer with the wrong state', async () => {
    const back = await api.raw('/auth/github/callback?code=c&state=forged', { headers: { cookie: 'nw_state=real' } });
    expect(back.headers.get('location')).toContain('refused');
  });

  it('will not start in production with a development shortcut on', () => {
    const live = { NODE_ENV: 'production', DATABASE_URL: 'x', QUEUE_URL: 'x', DEAD_QUEUE_URL: 'x', WEB_URL: 'https://x' };
    expect(readConfig(live).devLogin).toBe(false);
    for (const name of ['DEV_LOGIN', 'ALLOW_PRIVATE_HOSTS', 'MINUTE_MS']) {
      expect(() => readConfig({ ...live, [name]: '1' })).toThrow(`Refusing to start: ${name}`);
      expect(() => readConfig({ ...live, NODE_ENV: undefined, AWS_LAMBDA_FUNCTION_NAME: 'api', [name]: '1' })).toThrow('Refusing');
    }
  });
});

describe('sites', () => {
  it('can be added, changed, paused, given a new key and removed', async () => {
    const { body: { id } } = await api.call('POST', '/sites', { name: 'Atelier', url: 'https://atelier-watches.vercel.app' });
    const one = async () => (await api.call('GET', `/sites/${id}`)).body;
    expect((await one()).site).toMatchObject({ name: 'Atelier', intervalMinutes: 5, timeoutMs: 10_000 });
    expect((await one()).state).toBe('waiting');
    await api.call('PATCH', `/sites/${id}`, { intervalMinutes: 15, requiredText: '  ' });
    expect((await one()).site).toMatchObject({ intervalMinutes: 15, requiredText: null });
    await api.call('POST', `/sites/${id}/pause`, { hours: 2 });
    expect((await one()).state).toBe('paused');
    await api.call('POST', `/sites/${id}/pause`, { hours: 0 });
    expect((await one()).state).toBe('waiting');
    const before = (await one()).site.publicKey;
    expect((await api.call('POST', `/sites/${id}/key`)).body.publicKey).not.toBe(before);
    expect((await api.call('DELETE', `/sites/${id}`)).status).toBe(200);
    expect((await api.call('GET', `/sites/${id}`)).status).toBe(404);
  });

  it.each([
    [{ name: '', url: 'https://a.example' }, 'name'],
    [{ name: 'x', url: 'http://169.254.169.254/' }, 'url'],
    [{ name: 'x', url: 'http://localhost:22' }, 'url'],
    [{ name: 'x', url: 'nonsense' }, 'url'],
    [{ name: 'x', url: 'https://a.example', timeoutMs: 1 }, 'timeoutMs'],
  ])('refuses %j and names the field', async (body, field) => {
    const answer = await api.call('POST', '/sites', body);
    expect(answer.status).toBe(400);
    expect(answer.body.error.fields).toHaveProperty(field);
  });
  it('uses one error format, whatever goes wrong', async () => {
    const format = { error: { code: expect.any(String) as string, message: expect.any(String) as string } };
    for (const path of ['/nowhere', '/sites/999999', '/sites/abc', '/incidents/999999']) expect((await api.call('GET', path)).body).toMatchObject(format);
    const broken = await api.raw('/sites', { method: 'POST', body: '{nope', headers: { 'content-type': 'application/json' } });
    expect(broken.status).toBe(400);
    expect(await broken.json()).toMatchObject(format);
  });
});

it('shows an incident from its first failure to its recovery', async () => {
  const { body: { id } } = await api.call('POST', '/sites', { name: 'Blog', url: 'https://blog.example' });
  const start = Date.now() - 60 * MINUTE;
  const base = { statusCode: 200, totalMs: 100, firstByteMs: 50, failureType: null, detail: null, tries: 1, certificateEndsAt: null };
  for (const [i, good] of [true, false, false, false, true, true].entries()) {
    const at = new Date(start + i * 5 * MINUTE);
    await recordCheck(api.db, id, at, at, good ? { ...base, outcome: 'up' } : { ...base, outcome: 'down', statusCode: 500, failureType: 'status', tries: 2 }, 'http://dash');
    if (i === 3) {
      await api.db.update(schema.setting).set({ lastRunAt: new Date() });
      expect((await api.call('GET', '/now')).body.headline).toEqual({ text: 'Blog is down', tone: 'bad' });
    }
  }
  const now = (await api.call('GET', '/now')).body;
  expect(now.sites[0].checks.map((c: { outcome: string }) => c.outcome)).toEqual(['up', 'down', 'down', 'down', 'up', 'up']);
  expect(now.sites[0].uptimeDay).toBe(0.5);
  const site = (await api.call('GET', `/sites/${id}`)).body;
  expect(site.uptime).toEqual({ days7: 0.5, days30: 0.5, days90: 0.5 });
  const seen = (await api.call('GET', `/incidents/${site.incidents[0].id}`)).body;
  expect(seen.incident).toMatchObject({ siteName: 'Blog', saw: 'Answered 500' });
  expect(seen.incident).not.toHaveProperty('openKey');
  expect(Date.parse(seen.incident.endedAt) - Date.parse(seen.incident.startedAt)).toBe(15 * MINUTE);
  expect(seen.alerts.map((a: { kind: string }) => a.kind)).toEqual(['down', 'recovered']);
  expect(seen.checks).toHaveLength(6);
  const speed = (await api.call('GET', `/sites/${id}/speed?range=day`)).body;
  expect(speed).toHaveLength(6);
  expect(speed[1]).toMatchObject({ averageMs: null, failed: 1 });
  expect((await api.call('GET', `/sites/${id}/speed?range=year`)).status).toBe(400);
});

it('sends a test alert and saves quiet hours', async () => {
  const { body } = await api.call('POST', '/alerts/test');
  expect(api.queued.at(-1)).toMatchObject({ kind: 'alert', alertId: body.id });
  expect((await api.call('PUT', '/settings', { quietFrom: '23:00', quietTo: '07:00', letDownThrough: true })).status).toBe(200);
  expect((await api.call('GET', '/settings')).body).toMatchObject({ quietFrom: '23:00', quietTo: '07:00' });
  expect((await api.call('PUT', '/settings', { quietFrom: '25:00', quietTo: '07:00', letDownThrough: true })).status).toBe(400);
  expect((await api.call('PUT', '/settings', { quietFrom: '23:00', quietTo: null, letDownThrough: true })).status).toBe(400);
});
