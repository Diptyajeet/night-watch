import path from 'node:path';
import type { NextConfig } from 'next';

const api = process.env.API_URL ?? 'http://localhost:4100';
const dev = process.env.NODE_ENV !== 'production';

const security = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'same-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  {
    key: 'Content-Security-Policy',
    // Next puts small scripts in the page itself, hence 'unsafe-inline'. React already prints all error text as plain text.
    value: `default-src 'self'; script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'self'; form-action 'self' https://github.com`,
  },
];

export default {
  transpilePackages: ['@nw/core'],
  poweredByHeader: false,
  distDir: process.env.NEXT_DIST ?? '.next',
  turbopack: { root: path.join(import.meta.dirname, '../..') },
  headers: async () => [{ source: '/:path*', headers: security }],
  // The browser only ever talks to the dashboard's own address, so the sign-in cookie stays first-party.
  rewrites: async () => [{ source: '/api/:path*', destination: `${api}/:path*` }],
} satisfies NextConfig;
