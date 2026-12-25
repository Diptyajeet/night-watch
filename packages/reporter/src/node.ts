import { cleanUrl, scrub } from '../../core/src/scrub.ts';

/**
 * For servers. Copy dist/node.js into the project and use it like this:
 *   const report = nightWatch('https://<api>/intake/<site key>', 'https://<the site>');
 *   report(error);
 * It never throws and never keeps the process waiting. At most 20 reports are sent a minute.
 */
export function nightWatch(to: string, site: string): (error: unknown, url?: string) => void {
  let left = 20;
  let since = Date.now();
  return (error, url = site) => {
    try {
      if (Date.now() - since > 60_000) [left, since] = [20, Date.now()];
      if (left-- <= 0) return;
      const e = error instanceof Error ? error : new Error(String(error));
      const report = { type: e.name, message: scrub(e.message, 500), stack: scrub(e.stack ?? '', 2000), url: cleanUrl(url), at: new Date().toISOString() };
      fetch(to, {
        method: 'POST', body: JSON.stringify({ reports: [report] }), signal: AbortSignal.timeout(3000),
        headers: { 'content-type': 'text/plain', origin: new URL(site).origin },
      }).catch(() => undefined);
    } catch {
      // Reporting a problem must never cause one.
    }
  };
}
