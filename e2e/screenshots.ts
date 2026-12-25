import { chromium } from '@playwright/test';

// Takes pictures of a running `pnpm dev`: tsx e2e/screenshots.ts <folder> [path ...]
const [folder = 'shots', ...paths] = process.argv.slice(2);
const browser = await chromium.launch();
for (const [size, viewport] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]] as const) {
  const context = await browser.newContext({ viewport, baseURL: 'http://localhost:3100' });
  const page = await context.newPage();
  await page.goto('/api/auth/dev');
  await Promise.all(
    paths.map(async (path) => {
      const [address = '/', theme = 'dark'] = path.split('@');
      const tab = await (await browser.newContext({ viewport, baseURL: 'http://localhost:3100', storageState: await context.storageState() })).newPage();
      await tab.context().addCookies([{ name: 'nw_theme', value: theme, url: 'http://localhost:3100' }]);
      await tab.goto(address, { waitUntil: 'networkidle' });
      await tab.screenshot({ path: `${folder}/${size}${address.replace(/\W+/g, '-')}${theme}.png`, fullPage: true, style: 'nextjs-portal { display: none }' });
    }),
  );
}
await browser.close();
