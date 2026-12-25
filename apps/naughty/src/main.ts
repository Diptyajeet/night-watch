import { startNaughtySite } from './index.ts';

const site = await startNaughtySite(Number(process.env.PORT ?? 4600));
console.log(`Naughty site: ${site.url}  Break one: POST /control/shop {"mode":"error"}`);
