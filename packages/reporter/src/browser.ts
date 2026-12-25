import { cleanUrl, scrub } from '../../core/src/scrub.ts';

/*
 * Tells Night Watch about crashes on this page. Add it with one line:
 *   <script src="https://<dashboard>/reporter.js" data-to="https://<api>/intake/<site key>" async></script>
 * It must never break or slow the page, so every entry point swallows its own errors.
 */
const MAX_PER_VISIT = 20;
const BATCH = 8;
const WAIT_MS = 2000;

const to = (document.currentScript as HTMLScriptElement | null)?.dataset.to;
let waiting: object[] = [];
let left = MAX_PER_VISIT;
let timer: ReturnType<typeof setTimeout> | undefined;

function flush(): void {
  try {
    clearTimeout(timer);
    timer = undefined;
    while (to && waiting.length) {
      const body = JSON.stringify({ reports: waiting.splice(0, BATCH) });
      // `keepalive` lets the request finish after the page has closed. Plain text avoids an extra
      // permission request, and no cookies are sent. Older browsers get the beacon instead.
      if ('keepalive' in Request.prototype)
        fetch(to, { method: 'POST', body, keepalive: true, credentials: 'omit', headers: { 'content-type': 'text/plain' } }).catch(() => undefined);
      else navigator.sendBeacon(to, body);
    }
  } catch {
    waiting = [];
  }
}

export function report(error: unknown): void {
  try {
    if (!to || left <= 0) return;
    left--;
    const e = error as Partial<Error> | null | undefined;
    const known = typeof e === 'object' && e !== null && 'message' in e;
    waiting.push({
      type: String((known && e.name) || 'Error').slice(0, 100),
      message: scrub(String(known ? e.message : error), 500),
      stack: scrub(String((known && e.stack) || ''), 2000),
      url: cleanUrl(location.href),
      at: new Date().toISOString(),
    });
    if (waiting.length >= BATCH) flush();
    else timer ??= setTimeout(flush, WAIT_MS);
  } catch {
    // Silence is the point: the page matters more than the report.
  }
}

try {
  // A script from another site that did not allow sharing gives only "Script error." with no details.
  addEventListener('error', (event) => { if (event.error || event.message) report(event.error ?? event.message); });
  addEventListener('unhandledrejection', (event) => report(event.reason));
  addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
  (window as unknown as { NightWatch: object }).NightWatch = { report };
} catch {
  // As above.
}
