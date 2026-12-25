import { DAY_MINUTES } from '@nw/core';
import type { NewSite } from './sites.ts';

const pages = (path: string) => `https://diptyajeet.github.io/${path}/`;

// Render's free sites sleep, and all of them share 750 running hours a month. Checking more than
// once a day would keep them awake and use the hours up.
const render = { intervalMinutes: DAY_MINUTES, timeoutMs: 120_000, slowMs: 10_000, sleeps: true };

export const LIVE_SITES: NewSite[] = [
  { name: 'Portfolio', url: 'https://diptyajeet-kar.vercel.app' },
  { name: 'Atelier', url: 'https://atelier-watches.vercel.app' },
  { name: 'Resonance', url: 'https://resonance-sculptures.vercel.app' },
  { name: 'Kolkata After Dark', url: 'https://kolkata-after-dark.vercel.app' },
  { name: 'Bare Metal', url: 'https://bare-metal-ten.vercel.app' },
  { name: 'Sovereign', url: 'https://sovereign-fitness.vercel.app' },
  { name: 'College Programs', url: pages('college-programs'), intervalMinutes: 15 },
  { name: 'NEXUS demo', url: pages('nexus'), intervalMinutes: 15 },
  { name: 'fraud-stream demo', url: pages('fraud-stream'), intervalMinutes: 15 },
  { name: 'tiny-distributed-db demo', url: pages('tiny-distributed-db'), intervalMinutes: 15 },
  { name: 'Tokri', url: 'https://tokri-store.onrender.com', ...render },
  { name: 'Expense Tracker', url: 'https://personal-expense-tracker-mkau.onrender.com', ...render },
];
