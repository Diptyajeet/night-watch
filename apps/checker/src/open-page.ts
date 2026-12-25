import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import type { LookupFunction } from 'node:net';
import type { TLSSocket } from 'node:tls';
import { hostAddress, isPublicAddress, type FailureType } from '@nw/core';

const MAX_REDIRECTS = 5;
const MAX_BYTES = 1024 * 1024;

export interface PageResult {
  ok: boolean;
  statusCode: number | null;
  totalMs: number;
  firstByteMs: number | null;
  failureType: FailureType | null;
  detail: string | null;
  certificateEndsAt: Date | null;
}

export interface PageOptions {
  timeoutMs: number;
  requiredText?: string | null;
  userAgent: string;
  /** `host:port` pairs that may be private. Empty in production. */
  allowPrivateHosts?: string[];
  /** Tests replace this to pretend DNS gave a certain answer. */
  resolve?: (host: string) => Promise<LookupAddress[]>;
  /** Extra trusted certificate, for tests. */
  ca?: string;
}

class CheckFailure extends Error {
  readonly type: FailureType;
  readonly statusCode: number | null;
  constructor(type: FailureType, message: string, statusCode: number | null = null) {
    super(message);
    this.type = type;
    this.statusCode = statusCode;
  }
}

const REFUSED = 'Refused: this is a private or internal address';

const resolveAll = (host: string) =>
  new Promise<LookupAddress[]>((resolve, reject) =>
    dnsLookup(host, { all: true }, (error, found) => (error ? reject(error) : resolve(found))),
  );

/** Opens a page the way a visitor would, and says plainly what went wrong if it fails. Never throws. */
export async function openPage(address: string, options: PageOptions): Promise<PageResult> {
  const started = performance.now();
  const since = () => Math.round(performance.now() - started);
  const deadline = AbortSignal.timeout(options.timeoutMs);
  const facts = { firstByteMs: null as number | null, certificateEndsAt: null as Date | null, statusCode: null as number | null };
  try {
    let url = new URL(address);
    for (let hop = 0; ; hop++) {
      const next = await openOnce(url, options, deadline, facts, since);
      if (!next) break;
      if (hop === MAX_REDIRECTS) throw new CheckFailure('status', `Redirected more than ${MAX_REDIRECTS} times`, facts.statusCode);
      url = next;
    }
    return { ok: true, totalMs: since(), failureType: null, detail: null, ...facts };
  } catch (error) {
    const failure = classify(error, deadline.aborted);
    return { ok: false, totalMs: since(), failureType: failure.type, detail: failure.message, ...facts };
  }
}

interface Facts {
  firstByteMs: number | null;
  certificateEndsAt: Date | null;
  statusCode: number | null;
}

/** One request. Returns the next address if the answer was a redirect. */
async function openOnce(url: URL, options: PageOptions, deadline: AbortSignal, facts: Facts, since: () => number): Promise<URL | null> {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new CheckFailure('status', 'Redirected to something that is not a web page');
  const secure = url.protocol === 'https:';
  const port = url.port || (secure ? '443' : '80');
  const mayBePrivate = options.allowPrivateHosts?.includes(`${url.hostname}:${port}`) ?? false;

  const literal = hostAddress(url);
  if (literal && !mayBePrivate && !isPublicAddress(literal)) throw new CheckFailure('connect', REFUSED);

  // Node connects to exactly the address this returns. There is no second lookup in which the DNS
  // answer could change between our test and the connection.
  const lookup: LookupFunction = (host, wants, done) => {
    (options.resolve ?? resolveAll)(host).then(
      (found) => {
        if (!mayBePrivate && !found.every((a) => isPublicAddress(a.address))) return done(new CheckFailure('connect', REFUSED), '', 4);
        const first = found[0];
        if (!first) return done(new CheckFailure('dns', 'No address found'), '', 4);
        if (wants.all) done(null, found);
        else done(null, first.address, first.family);
      },
      (error: unknown) => done(new CheckFailure('dns', codeOf(error) ?? 'The name could not be found'), '', 4),
    );
  };

  return new Promise((resolve, reject) => {
    const request = (secure ? https : http).request(
      url,
      {
        lookup,
        agent: false, // A new connection each time, so the timing is honest.
        signal: deadline,
        headers: { 'user-agent': options.userAgent, accept: 'text/html,*/*;q=0.8', 'accept-encoding': 'identity' },
        ...(options.ca ? { ca: options.ca } : {}),
      },
      (response) => {
        facts.firstByteMs = since();
        const status = (facts.statusCode = response.statusCode ?? 0);
        if (secure) {
          const { valid_to } = (response.socket as TLSSocket).getPeerCertificate();
          if (valid_to) facts.certificateEndsAt = new Date(valid_to);
        }
        const { location } = response.headers;
        if (status >= 300 && status < 400 && location) {
          response.destroy();
          return URL.canParse(location, url.href) ? resolve(new URL(location, url)) : reject(new CheckFailure('status', 'Redirected to a broken address', status));
        }
        if (status < 200 || status >= 300) {
          response.destroy();
          return reject(new CheckFailure('status', `Answered ${status}`, status));
        }

        const chunks: Buffer[] = [];
        let size = 0;
        const finish = () => {
          if (options.requiredText && !Buffer.concat(chunks).toString('utf8').includes(options.requiredText))
            return reject(new CheckFailure('content', 'The expected text is missing', status));
          resolve(null);
        };
        response.on('data', (chunk: Buffer) => {
          chunks.push(chunk);
          size += chunk.length;
          if (size < MAX_BYTES) return;
          finish(); // Enough to judge the page by.
          response.destroy();
        });
        response.on('end', finish);
        response.on('error', reject);
        response.on('close', () => reject(new CheckFailure('connect', 'The connection closed before the page was complete', status)));
      },
    );
    request.on('error', reject);
    request.end();
  });
}

const codeOf = (error: unknown): string | null =>
  error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : null;

function classify(error: unknown, timedOut: boolean): CheckFailure {
  if (error instanceof CheckFailure) return error;
  if (timedOut) return new CheckFailure('timeout', 'No complete answer in time');
  const code = codeOf(error);
  if (code && /CERT|SSL|TLS|SIGNATURE|UNABLE_TO|EPROTO/.test(code)) return new CheckFailure('tls', `The certificate or secure connection is not valid (${code})`);
  if (code === 'ECONNREFUSED') return new CheckFailure('connect', 'The connection was refused');
  if (code === 'ECONNRESET') return new CheckFailure('connect', 'The connection was cut');
  return new CheckFailure('connect', `Could not connect (${code ?? 'unknown reason'})`);
}
