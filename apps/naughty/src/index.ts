import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

/** A site that misbehaves on request, plus a stand-in for Telegram and Discord. For development and tests only. */
export const MODES = ['ok', 'error', 'slow', 'hang', 'loop', 'half', 'wrong-text', 'crash'] as const;
export type Mode = (typeof MODES)[number];

export interface NaughtySite {
  url: string;
  port: number;
  setMode(name: string, mode: Mode): void;
  /** Every message the pretend Telegram and Discord received. */
  messages: { channel: 'telegram' | 'discord'; text: string }[];
  /** How many times each path was opened. */
  hits: Map<string, number>;
  /** Makes the next `n` Telegram sends fail. */
  failTelegram(n: number): void;
  close(): Promise<void>;
}

const page = (name: string) => `<!doctype html><title>${name}</title><h1>Welcome to ${name}</h1>`;

async function bodyOf(req: IncomingMessage): Promise<Record<string, unknown>> {
  let text = '';
  for await (const chunk of req) text += chunk;
  return JSON.parse(text || '{}') as Record<string, unknown>;
}

export async function startNaughtySite(port = 0): Promise<NaughtySite> {
  const modes = new Map<string, Mode>();
  const messages: NaughtySite['messages'] = [];
  const hits = new Map<string, number>();
  let telegramFailures = 0;

  function behave(mode: Mode, name: string, res: ServerResponse, path: string) {
    const html = (status: number, body: string) => void res.writeHead(status, { 'content-type': 'text/html' }).end(body);
    switch (mode) {
      case 'ok':
        return html(200, page(name));
      case 'error':
        return html(500, 'Something broke');
      case 'wrong-text':
        return html(200, '<h1>Application error</h1>');
      case 'slow':
        return void setTimeout(() => html(200, page(name)), 2000);
      case 'hang':
        return; // Never answers.
      case 'loop':
        return void res.writeHead(302, { location: path }).end();
      case 'half':
        // Promises 5,000 bytes, sends a few, then cuts the line.
        res.writeHead(200, { 'content-length': '5000' }).write('<h1>Wel');
        return void setTimeout(() => res.destroy(), 30);
      case 'crash':
        return void res.destroy();
    }
  }

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://naughty');
    const [, area, name = ''] = url.pathname.split('/');
    const json = (status: number, value: unknown) => void res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
    hits.set(url.pathname, (hits.get(url.pathname) ?? 0) + 1);

    if (area === 'site') return behave(modes.get(name) ?? 'ok', name, res, url.pathname);
    if (area === 'do') return behave(name as Mode, 'naughty', res, url.pathname);
    if (area === 'crashy') {
      // A page with the reporter on it, and secrets planted in everything that goes wrong.
      const attribute = (key: string) => (url.searchParams.get(key) ?? '').replace(/["<>&]/g, '');
      return void res.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><title>Crashy</title>
<script src="${attribute('script')}" data-to="${attribute('to')}"></script>
<form><input name="card" value="4111 1111 1111 1111"></form>
<script>
  document.cookie = 'secret_cookie=biscuit99';
  localStorage.setItem('k', 'storage_secret');
  function brew(tea) { return tea.leaves.count; }
  Promise.reject(new Error('Sign-in failed for asha@example.com, password: hunter2'));
  NightWatch.report(new RangeError('Token sk_live_notARealKey123456 was refused'));
  brew(undefined);
</script>`);
    }
    if (area === 'slow') return void setTimeout(() => behave('ok', 'slow', res, ''), Number(url.searchParams.get('ms') ?? 1000));
    if (area === 'status') return void res.writeHead(Number(name)).end();
    if (area === 'go') return void res.writeHead(302, { location: url.searchParams.get('to') ?? '/' }).end();
    if (area === 'big') {
      // Sends for as long as the reader listens.
      const more = () => { while (!res.destroyed && res.write('x'.repeat(65_536))); };
      res.writeHead(200).on('drain', more);
      return more();
    }
    if (area === 'control' && req.method === 'POST')
      return void bodyOf(req).then((b) => { modes.set(name, b.mode as Mode); json(200, { ok: true }); });
    if (area === 'messages') {
      if (req.method === 'DELETE') messages.length = 0;
      return json(200, messages);
    }
    if (area === 'telegram' && req.method === 'POST')
      return void bodyOf(req).then((b) => {
        if (telegramFailures > 0) {
          telegramFailures--;
          return json(502, { ok: false, description: 'Bad Gateway' });
        }
        messages.push({ channel: 'telegram', text: String(b.text) });
        console.log(`\n[pretend Telegram]\n${String(b.text)}\n`);
        json(200, { ok: true });
      });
    if (area === 'discord' && req.method === 'POST')
      return void bodyOf(req).then((b) => { messages.push({ channel: 'discord', text: String(b.content) }); res.writeHead(204).end(); });
    json(404, { error: 'Not here' });
  });
  await new Promise<void>((resolve) => server.listen(port, resolve));
  const actual = (server.address() as AddressInfo).port;
  return {
    url: `http://localhost:${actual}`,
    port: actual,
    setMode: (name, mode) => void modes.set(name, mode),
    messages,
    hits,
    failTelegram: (n) => void (telegramFailures = n),
    close: () => new Promise((resolve) => { server.close(() => resolve()); server.closeAllConnections(); }),
  };
}
