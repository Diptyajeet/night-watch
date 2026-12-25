import https from 'node:https';
import type { AddressInfo } from 'node:net';
import { startNaughtySite, type NaughtySite } from '@nw/naughty';
import { generate } from 'selfsigned';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openPage, type PageOptions } from '../src/open-page.ts';

let site: NaughtySite;
beforeAll(async () => void (site = await startNaughtySite()));
afterAll(() => site.close());

const open = (path: string, more: Partial<PageOptions> = {}) =>
  openPage(path.startsWith('http') ? path : site.url + path, {
    timeoutMs: 1000, userAgent: 'NightWatch/1.0 (+test)', allowPrivateHosts: [`localhost:${site.port}`], ...more,
  });

describe('failure types', () => {
  it('records a good page with its times', async () => {
    const page = await open('/do/ok', { requiredText: 'Welcome' });
    expect(page).toMatchObject({ ok: true, statusCode: 200, failureType: null });
    expect(page.firstByteMs).toBeLessThanOrEqual(page.totalMs);
  });
  it.each([
    ['/do/error', 'status', 500],
    ['/status/404', 'status', 404],
    ['/do/loop', 'status', 302],
    ['/do/hang', 'timeout', null],
    ['/do/slow', 'timeout', null],
    ['/do/half', 'connect', 200],
    ['/do/crash', 'connect', null],
    ['/do/wrong-text', 'content', 200],
    ['http://name-that-does-not-exist.invalid/', 'dns', null],
  ] as const)('%s gives %s', async (path, failureType, statusCode) => {
    const page = await open(path, { requiredText: 'Welcome' });
    expect(page).toMatchObject({ ok: false, failureType, statusCode });
    expect(page.totalMs).toBeLessThan(1500);
  });
  it('gives "connect" when nothing is listening', async () => {
    expect(await open('http://127.0.0.1:9/', { allowPrivateHosts: ['127.0.0.1:9'] })).toMatchObject({ failureType: 'connect' });
  });
  it('gives "tls" for a certificate nobody trusts, and reads the end date of a good one', async () => {
    const notAfterDate = new Date(Date.now() + 5 * 86_400_000);
    const pem = await generate([{ name: 'commonName', value: 'localhost' }], {
      notAfterDate, extensions: [{ name: 'subjectAltName', altNames: [{ type: 2, value: 'localhost' }] }],
    } as never);
    const server = https.createServer({ key: pem.private, cert: pem.cert }, (_, res) => void res.end('hi')).listen(0);
    const { port } = server.address() as AddressInfo;
    const allowPrivateHosts = [`localhost:${port}`];
    expect(await open(`https://localhost:${port}/`, { allowPrivateHosts })).toMatchObject({ ok: false, failureType: 'tls' });
    const good = await open(`https://localhost:${port}/`, { allowPrivateHosts, ca: pem.cert });
    expect(good.ok).toBe(true);
    expect(Math.abs(good.certificateEndsAt!.getTime() - notAfterDate.getTime())).toBeLessThan(2000);
    server.close();
  });
  it('stops reading a page that never ends', async () => {
    const page = await open('/big', { timeoutMs: 5000 });
    expect(page.ok).toBe(true);
  });
  it('follows five redirects at most', async () => {
    const hops = (n: number): string => (n ? `/go?to=${encodeURIComponent(hops(n - 1))}` : '/do/ok');
    expect((await open(hops(5))).ok).toBe(true);
    expect(await open(hops(6))).toMatchObject({ ok: false, failureType: 'status' });
  });
});

describe('private addresses are refused', () => {
  const refused = { ok: false, failureType: 'connect', detail: expect.stringContaining('Refused') as string };
  const none = { allowPrivateHosts: [] };

  it.each(['127.0.0.1', '127.1', '0x7f000001', '2130706433', '0177.0.0.1', '[::1]', '[::ffff:127.0.0.1]', '169.254.169.254', '10.0.0.1', '192.168.0.1', '[fd00:ec2::254]', '0.0.0.0'])(
    'written as %s', async (host) => expect(await open(`http://${host}:${site.port}/do/ok`, none)).toMatchObject(refused),
  );
  it('behind a name', async () => {
    expect(await open('/do/ok', none)).toMatchObject(refused);
  });
  it('when only one of several DNS answers is private', async () => {
    const resolve = async () => [{ address: '1.1.1.1', family: 4 }, { address: '10.0.0.5', family: 4 }];
    expect(await open('http://mixed.example/', { ...none, resolve })).toMatchObject(refused);
  });
  it('after a redirect, by number and by name', async () => {
    const before = site.hits.get('/do/ok') ?? 0;
    expect(await open(`/go?to=http://127.0.0.1:${site.port}/do/ok`)).toMatchObject(refused);
    expect(await open('/go?to=http://metadata.example/', { resolve: async (h) => [{ address: h === 'localhost' ? '127.0.0.1' : '169.254.169.254', family: 4 }] })).toMatchObject(refused);
    expect(site.hits.get('/do/ok') ?? 0).toBe(before);
  });
  it('when the DNS answer changes between two lookups', async () => {
    // First public, then private. The connection must use the answer that was tested, so each request looks up once.
    let lookups = 0;
    const resolve = async () => [{ address: lookups++ ? '127.0.0.1' : '1.1.1.1', family: 4 }];
    const page = await open(`http://changing.example:${site.port}/do/ok`, { ...none, resolve, timeoutMs: 500 });
    expect(page.ok).toBe(false);
    expect(lookups).toBe(1);
    expect(await open(`http://changing.example:${site.port}/do/ok`, { ...none, resolve })).toMatchObject(refused);
  });
});
