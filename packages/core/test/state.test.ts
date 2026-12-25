import { describe, expect, it } from 'vitest';
import { headline, siteState, type SiteState } from '../src/index.ts';

const sites = (...states: SiteState[]) => states.map((state, i) => ({ name: `S${i}`, state }));

describe('the headline', () => {
  it.each([
    [sites('up', 'up'), 'All 2 sites are up'],
    [sites('up', 'down'), 'S1 is down'],
    [sites('down', 'down', 'up'), 'S0 and S1 are down'],
    [sites('down', 'down', 'down', 'down', 'up'), '4 of 5 sites are down'],
    [sites('up', 'paused'), '1 site is up, 1 paused'],
    [sites('failing', 'up'), 'S0 failed the last check'],
    [[], 'No sites to watch yet'],
  ])('%#: %s', (list, text) => expect(headline(list, false, 1000).text).toBe(text));

  it('never says all is well when the data is old or the checker is broken', () => {
    expect(headline(sites('up'), false, 7_200_000)).toEqual({ text: 'Nothing has been checked for 2 h', tone: 'bad' });
    expect(headline(sites('up'), true, 0).tone).toBe('bad');
  });
});

it('works out the state of one site', () => {
  const facts = { paused: false, isDown: false, failStreak: 0, slowMs: 500, recent: [{ outcome: 'up' as const, totalMs: 100 }] };
  expect(siteState(facts)).toBe('up');
  expect(siteState({ ...facts, recent: [] })).toBe('waiting');
  expect(siteState({ ...facts, recent: Array.from({ length: 6 }, () => ({ outcome: 'up' as const, totalMs: 900 })) })).toBe('slow');
  expect(siteState({ ...facts, failStreak: 1 })).toBe('failing');
  expect(siteState({ ...facts, isDown: true })).toBe('down');
  expect(siteState({ ...facts, isDown: true, paused: true })).toBe('paused');
});
