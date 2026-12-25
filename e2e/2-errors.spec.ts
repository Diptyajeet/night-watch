import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const NAUGHTY = 'http://localhost:4601';

test('a crash on a page with the reporter reaches the Errors screen without its secrets', async ({ page, context }) => {
  await page.goto('/api/auth/dev');
  await page.goto('/settings/sites/new');
  await page.getByLabel('Name').fill('Crashy');
  await page.getByLabel('Address').fill(`${NAUGHTY}/site/crashy`);
  await page.getByRole('button', { name: 'Add site' }).click();
  await page.getByRole('link', { name: 'Change settings' }).click();
  const snippet = await page.locator('pre').innerText();
  const [, script, to] = /src="([^"]+)" data-to="([^"]+)"/.exec(snippet)!;

  const address = `${NAUGHTY}/crashy?${new URLSearchParams({ script: script!, to: to! })}`;
  const elsewhere = await context.browser()!.newContext();
  await elsewhere.newPage(); // Like a real browser, it stays open after the tab is closed.
  const visitor = await elsewhere.newPage();
  const sent: string[] = [];
  visitor.on('request', (r) => { if (r.url().includes('/intake/')) sent.push(r.postData() ?? ''); });
  await visitor.goto(address);
  await expect(() => expect(sent.length).toBeGreaterThan(0)).toPass();
  // This time, leave before the two seconds are up: the reports must go out as the page closes.
  await visitor.goto(address);
  await visitor.close();
  const secrets = ['asha@example.com', 'hunter2', 'sk_live', '4111', 'biscuit99', 'storage_secret'];
  for (const secret of secrets) expect(sent.join()).not.toContain(secret);

  const refreshUntil = (text: string | RegExp) =>
    expect(async () => { await page.reload(); await expect(page.getByText(text).first()).toBeVisible({ timeout: 500 }); }).toPass();
  await page.goto('/errors');
  await refreshUntil(/Sign-in failed for \[email\], password: \[hidden\]/);
  await expect(page.getByText(/Token \[token\] was refused/)).toBeVisible();
  await page.getByRole('link', { name: /Cannot read properties of undefined/ }).click();
  await expect(page.getByText('at brew').first()).toBeVisible();
  await refreshUntil(/Seen 2 times/);
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(violations).toEqual([]);

  await page.getByRole('button', { name: 'Mark as resolved' }).click();
  await expect(page.getByText('Resolved', { exact: true })).toBeVisible();
});

test('markup inside a report is shown as text and never runs', async ({ page }) => {
  await page.goto('/api/auth/dev');
  await page.goto('/settings');
  await page.getByRole('link', { name: 'Crashy' }).click();
  const to = /data-to="([^"]+)"/.exec(await page.locator('pre').innerText())![1]!;
  const evil = '<img src=x onerror="document.title=\'owned\'"><script>document.title="owned"</script>';
  const response = await fetch(to, {
    method: 'POST', headers: { origin: NAUGHTY, 'content-type': 'text/plain' },
    body: JSON.stringify({ reports: [{ type: 'Evil', message: evil, stack: evil, url: `javascript:alert(1)`, at: new Date().toISOString() }] }),
  });
  expect(response.status).toBe(200);
  await expect(async () => { await page.goto('/errors'); await page.getByRole('link', { name: /^Evil/ }).click({ timeout: 500 }); }).toPass();
  await expect(page.locator('pre')).toContainText('<img src=x');
  expect(await page.title()).not.toBe('owned');
  expect(await page.locator('main img').count()).toBe(0);
});

test('the reporter file is the one that was measured', () => {
  expect(readFileSync('packages/reporter/dist/reporter.js', 'utf8')).toBe(readFileSync('apps/web/public/reporter.js', 'utf8'));
});
