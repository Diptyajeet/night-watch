import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  applyCheck, clockOf, dayOf, groupingKey, holdUntil, HOUR, isPublicAddress, isSlow, looksLikeCheckerProblem,
  NEW_HEALTH, quietUntil, retryDelayMs, ruleFor, scrub, slotOf, startOfDay, summariseDay, uptimeOf, whyNotCheckable,
} from '../src/index.ts';

const at = (minute: number) => new Date(Date.UTC(2026, 11, 25, 8, 35 + minute));
const run = (checks: boolean[], interval = 5) => {
  let health = NEW_HEALTH;
  return checks.map((good, i) => {
    const step = applyCheck(health, good, at(i * interval), ruleFor(interval));
    health = step.health;
    return step.event;
  });
};

describe('incident rules', () => {
  it('opens after 3 failures, dated from the first, and closes after 2 good checks', () => {
    const events = run([true, false, false, false, false, true, true]);
    expect(events.map((e) => e?.type ?? null)).toEqual([null, null, null, 'opened', null, null, 'closed']);
    expect(events[3]).toEqual({ type: 'opened', startedAt: at(5) });
    expect(events[6]).toEqual({ type: 'closed', endedAt: at(25) });
  });

  it('judges a site checked once a day on one check', () => {
    expect(run([false, true], 1440).map((e) => e?.type)).toEqual(['opened', 'closed']);
  });

  it('never opens twice or closes what is not open, for any sequence', () => {
    fc.assert(
      fc.property(fc.array(fc.boolean(), { maxLength: 200 }), fc.constantFrom(5, 15, 1440), (checks, interval) => {
        const rule = ruleFor(interval);
        let open = false;
        run(checks, interval).forEach((event, i) => {
          const last = (n: number) => checks.slice(Math.max(0, i + 1 - n), i + 1);
          if (event?.type === 'opened') {
            expect(open).toBe(false);
            expect(last(rule.downAfter)).toEqual(Array(rule.downAfter).fill(false));
            open = true;
          } else if (event?.type === 'closed') {
            expect(open).toBe(true);
            expect(last(rule.recoverAfter)).toEqual(Array(rule.recoverAfter).fill(true));
            open = false;
          } else {
            // Nothing happened, so nothing should have been due.
            const due = open ? { n: rule.recoverAfter, good: true } : { n: rule.downAfter, good: false };
            expect(last(due.n).length === due.n && last(due.n).every((c) => c === due.good)).toBe(false);
          }
        });
      }),
      { numRuns: 1000 },
    );
  });

  it('blames the checker only when everything fails', () => {
    const bad = { good: false, alreadyDown: false };
    expect(looksLikeCheckerProblem([bad, bad, bad])).toBe(true);
    expect(looksLikeCheckerProblem([bad, bad, { good: true, alreadyDown: false }])).toBe(false);
    expect(looksLikeCheckerProblem([bad, bad])).toBe(false);
    expect(looksLikeCheckerProblem([bad, { good: false, alreadyDown: true }, { good: false, alreadyDown: true }])).toBe(false);
  });

  it('calls a site slow from the median of the last 6 checks', () => {
    expect(isSlow([900, 900, 900, 900, 100, 100], 800)).toBe(true);
    expect(isSlow([9000, 9000, 100, 100, 100, 100], 800)).toBe(false);
    expect(isSlow([900, 900], 800)).toBe(false);
  });
});

describe('time', () => {
  it('uses IST days and clocks', () => {
    expect(dayOf(new Date('2026-12-25T18:29:59Z'))).toBe('2026-12-25');
    expect(dayOf(new Date('2026-12-25T18:30:00Z'))).toBe('2026-12-26');
    expect(startOfDay('2026-12-26')).toEqual(new Date('2026-12-25T18:30:00Z'));
    expect(clockOf(new Date('2026-12-25T08:35:00Z'))).toBe('14:05');
  });
  it('gives two runs in one slot the same slot', () => {
    expect(slotOf(at(0), 300_000)).toEqual(slotOf(new Date(at(0).getTime() + 299_999), 300_000));
  });
});

describe('uptime', () => {
  it('counts asleep as working, leaves out unknown, and has no answer without checks', () => {
    const day = summariseDay([
      { outcome: 'up', totalMs: 100 }, { outcome: 'asleep', totalMs: 50_000 },
      { outcome: 'down', totalMs: 5 }, { outcome: 'unknown', totalMs: 5 },
    ]);
    expect(day).toEqual({ checks: 3, up: 1, asleep: 1, down: 1, medianMs: 100, slowestMs: 100 });
    expect(uptimeOf([day])).toBeCloseTo(2 / 3);
    expect(uptimeOf([])).toBeNull();
  });
});

describe('privacy', () => {
  it.each([
    ['Failed for asha.rao+test@example.co.in today', 'asha.rao'],
    ['GET https://a.example/reset?token=abc123&u=9 failed', 'abc123'],
    ['at https://a.example/page#access=xyz987', 'xyz987'],
    ['fetch /api/me?email=me%40example.com', 'me%40'],
    ['mail me%40example.com bounced', 'me%40'],
    ['password: hunter2', 'hunter2'],
    ['{"password":"correct horse battery"}', 'horse'],
    ["{ userPassword: 'p@ss w0rd' }", 'w0rd'],
    ['password is swordfish', 'swordfish'],
    ['Authorization: Bearer abc.def-ghi', 'abc.def'],
    ['jwt eyJhbGciOiJI.eyJzdWIiOiIx.sig-part_x', 'eyJ'],
    ['key sk_live_notARealKey123456', 'notAReal'],
    ['key AKIAIOSFODNN7EXAMPLE', 'AKIA'],
    ['card 4111 1111 1111 1111 declined', '1111'],
    ['call +91 98300 12345', '98300'],
    ['https://bob:s3cret@db.example/x', 's3cret'],
  ])('hides the private part of %j', (text, secret) => {
    expect(scrub(text)).not.toContain(secret);
  });

  it('keeps ordinary error text readable', () => {
    const text = "TypeError: Cannot read properties of undefined (reading 'price')\n    at Cart.total (https://a.example/assets/index-4f3a9c2b.js:12:3456)";
    expect(scrub(text)).toBe(text);
    expect(scrub('What? No items')).toBe('What? No items');
  });

  it('is stable when run twice, and quick on hostile text', () => {
    fc.assert(fc.property(fc.string({ maxLength: 300 }), (s) => void expect(scrub(scrub(s))).toBe(scrub(s))));
    for (const evil of ['a-'.repeat(20_000), '1 '.repeat(20_000), 'a@'.repeat(20_000), 'token='.repeat(9000), 'a.'.repeat(20_000)]) {
      const start = performance.now();
      scrub(evil);
      expect(performance.now() - start).toBeLessThan(250);
    }
  });
});

describe('grouping', () => {
  const origin = 'https://a.example';
  const error = (stack: string, message = 'x') => ({ type: 'TypeError', message, stack });
  const chrome = 'TypeError: x\n    at Cart.total (https://a.example/assets/index-4f3a9c2b.js:12:34)\n    at render (https://cdn.other/react.js:1:2)\n    at https://a.example/assets/index-4f3a9c2b.js:9:9';

  it('ignores line numbers, file hashes, other hosts and the message', () => {
    const later = chrome.replaceAll('4f3a9c2b', '99aa88bb').replace(':12:34', ':80:1').replace('cdn.other/react', 'cdn.other/react2');
    expect(groupingKey(error(chrome), [origin])).toBe(groupingKey(error(later, 'other'), [origin]));
  });
  it('reads Firefox and Safari traces', () => {
    const firefox = 'total@https://a.example/app.js:12:34\n@https://a.example/app.js:1:1';
    expect(groupingKey(error(firefox), [origin])).toBe('TypeError\ntotal@/app.js\n@/app.js');
  });
  it('keeps different functions apart', () => {
    expect(groupingKey(error(chrome), [origin])).not.toBe(groupingKey(error(chrome.replace('Cart.total', 'Cart.add')), [origin]));
  });
  it('falls back to the message without its changing parts', () => {
    const key = (m: string) => groupingKey(error('', m), [origin]);
    expect(key('Order 1234 missing')).toBe(key('Order 99 missing'));
    expect(key('Order 1234 missing')).not.toBe(key('User 1234 missing'));
  });
});

describe('alert policy', () => {
  const now = new Date('2026-12-25T18:00:00Z'); // 23:30 IST
  const off = { from: null, to: null, letDownThrough: true };
  const quiet = { from: '23:00', to: '07:00', letDownThrough: true };

  it('holds everything but "down" in quiet hours, also past midnight', () => {
    expect(holdUntil('new_error', now, [], quiet)).toEqual(new Date('2026-12-26T01:30:00Z'));
    expect(holdUntil('down', now, [], quiet)).toBeNull();
    expect(holdUntil('down', now, [], { ...quiet, letDownThrough: false })).not.toBeNull();
    expect(quietUntil(new Date('2026-12-26T01:29:59Z'), quiet)).toEqual(new Date('2026-12-26T01:30:00Z'));
    expect(quietUntil(new Date('2026-12-26T01:30:00Z'), quiet)).toBeNull();
  });
  it('sends at most 10 an hour, and errors stop at 7', () => {
    const sent = (n: number) => Array.from({ length: n }, (_, i) => new Date(now.getTime() - 60_000 * (i + 1)));
    expect(holdUntil('down', now, sent(9), off)).toBeNull();
    expect(holdUntil('new_error', now, sent(7), off)).not.toBeNull();
    expect(holdUntil('down', now, sent(10), off)).toEqual(new Date(now.getTime() - 600_000 + HOUR + 1000));
  });
  it('waits longer after each failure, up to what SQS allows', () => {
    expect([1, 2, 3, 20].map(retryDelayMs)).toEqual([30_000, 60_000, 120_000, 900_000]);
  });
});

describe('blocked addresses', () => {
  it.each([
    '127.0.0.1', '127.9.9.9', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '0.0.0.0',
    '100.64.0.1', '192.0.2.1', '198.18.0.1', '224.0.0.1', '255.255.255.255', '::1', '::', 'fe80::1', 'fc00::1',
    'fd00:ec2::254', '::ffff:127.0.0.1', '::ffff:a9fe:a9fe', '64:ff9b::a9fe:a9fe', '2002:7f00:1::', '2001:db8::1', 'ff02::1', 'nonsense',
  ])('refuses %s', (ip) => expect(isPublicAddress(ip)).toBe(false));
  it.each(['1.1.1.1', '76.76.21.21', '2606:4700::1111'])('allows %s', (ip) => expect(isPublicAddress(ip)).toBe(true));
  it.each([
    'http://localhost', 'http://a.localhost:80', 'http://127.1', 'http://0x7f.0.0.1', 'http://2130706433', 'http://017700000001',
    'http://[::1]/', 'http://[::ffff:7f00:1]/', 'http://169.254.169.254/latest', 'ftp://example.com', 'https://u:p@example.com', 'x', 'http://db.internal',
  ])('will not add %s', (url) => expect(whyNotCheckable(url)).not.toBeNull());
  it('allows a normal site', () => expect(whyNotCheckable('https://diptyajeet.github.io/nexus/')).toBeNull());
});
