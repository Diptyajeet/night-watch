import { connect } from '@nw/db';
import { createQueue, readConfig } from '@nw/runtime';
import { SwaggerModule } from '@nestjs/swagger';
import { createApp, describeApi } from './app.ts';

// The local server. On AWS, lambda.ts is used instead.
const config = readConfig(process.env);
const app = await createApp({ config, queue: createQueue(config), db: connect(config.databaseUrl).db, now: () => new Date() });
SwaggerModule.setup('docs', app, () => describeApi(app), { ui: false });
await app.listen(Number(process.env.PORT ?? 4100));
console.log(`API: ${config.apiUrl}  Its description: ${config.apiUrl}/docs-json`);
