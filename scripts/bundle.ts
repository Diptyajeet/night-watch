import { rmSync } from 'node:fs';
import { build } from 'esbuild';

// Turns one Lambda and everything it imports into one file: dist/lambda.mjs
rmSync('dist', { recursive: true, force: true });
const { metafile } = await build({
  entryPoints: [process.argv[2]!],
  outfile: 'dist/lambda.mjs',
  bundle: true,
  minify: true,
  keepNames: true, // Nest names its routes and modules after classes.
  platform: 'node',
  target: 'node24',
  format: 'esm',
  // Some dependencies still use require(), which ES modules do not have.
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  // Nest looks for these optional packages and carries on without them.
  external: ['@nestjs/microservices', '@nestjs/websockets', '@fastify/static', 'class-validator', 'class-transformer'],
  metafile: true,
  logLevel: 'warning',
});
console.log(`dist/lambda.mjs: ${Math.round(Object.values(metafile.outputs)[0]!.bytes / 1024)} KB`);
