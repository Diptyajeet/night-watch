import { mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

const bundle = async (entry: string, options: object) =>
  (await build({ entryPoints: [entry], bundle: true, minify: true, write: false, ...options })).outputFiles[0]!.contents;

const browser = await bundle('src/browser.ts', { format: 'iife', target: ['chrome90', 'firefox90', 'safari15'] });
const node = await bundle('src/node.ts', { format: 'esm', platform: 'node', target: 'node20', minify: false });
const size = gzipSync(browser).length;
if (size > 3000) throw new Error(`The reporter is ${size} bytes compressed. The limit is 3,000.`);
mkdirSync('dist', { recursive: true });
writeFileSync('dist/reporter.js', browser);
writeFileSync('dist/node.js', node);
// The dashboard serves it to the other sites.
writeFileSync('../../apps/web/public/reporter.js', browser);
console.log(`Reporter: ${size} bytes compressed`);
