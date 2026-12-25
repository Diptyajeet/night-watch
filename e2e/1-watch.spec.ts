import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const NAUGHTY = 'http://localhost:4601';
const setMode = (site: string, mode: string) => fetch(`${NAUGHTY}/control/${site}`, { method: 'POST', body: JSON.stringify({ mode }) });
const messages = async () => ((await (await fetch(`${NAUGHTY}/messages`)).json()) as { text: string }[]).map((m) => m.text.split('\n')[0]);

async function signIn(page: Page) {
  await page.goto('/');
  await expect(page).toHaveURL(/sign-in/);
  await page.getByRole('link', { name: 'Sign in locally' }).click();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
}

test('the owner adds a site, it breaks and is repaired, and each sends one message', async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('No sites to watch yet');

  await page.getByRole('link', { name: 'Add a site' }).click();
  await page.getByLabel('Name').fill('Tea shop');
  await page.getByLabel('Address').fill('http://10.0.0.1/');
  await page.getByRole('button', { name: 'Add site' }).click();
  await expect(page.getByRole('alert').first()).toHaveText('Private and internal addresses are not allowed');
  await page.getByLabel('Address').fill(`${NAUGHTY}/site/tea`);
  await page.getByLabel('Text the page must contain').fill('Welcome');
  await page.getByRole('button', { name: 'Add site' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tea shop');

  const headline = (text: string) =>
    expect(async () => {
      await page.goto('/');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(text, { timeout: 500 });
    }).toPass({ timeout: 40_000 });
  await headline('Tea shop is up');

  await setMode('tea', 'error');
  await headline('Tea shop is down');
  await page.getByRole('link', { name: 'Tea shop' }).last().click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Tea shop has been down');
  await expect(page.getByText('Incident opened')).toBeVisible();

  await setMode('tea', 'ok');
  await headline('Tea shop is up');
  await page.getByRole('link', { name: 'Tea shop' }).last().click();
  await expect(page.getByText('Incident closed')).toBeVisible();
  await expect(async () => expect(await messages()).toEqual(['DOWN: Tea shop', 'UP AGAIN: Tea shop'])).toPass();
});

test('settings: quiet hours are kept, and a test alert arrives', async ({ page }) => {
  await signIn(page);
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Send a test alert' }).click();
  await expect(async () => expect(await messages()).toContain('TEST')).toPass();
  await page.getByLabel(/Hold messages back/).check();
  await page.getByRole('button', { name: 'Save quiet hours' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('From (IST)')).toHaveValue('23:00');
  await page.getByLabel(/Hold messages back/).uncheck();
  await page.getByRole('button', { name: 'Save quiet hours' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
});

test('every screen passes the accessibility checks in both themes, and fits a phone', async ({ page }) => {
  await signIn(page);
  const paths = ['/', '/sites/1', '/incidents/1', '/errors', '/settings', '/settings/sites/1', '/settings/sites/new', '/sign-in', '/status'];
  for (const theme of ['dark', 'light']) {
    await page.context().addCookies([{ name: 'nw_theme', value: theme, url: 'http://localhost:3101' }]);
    for (const path of paths) {
      await page.setViewportSize({ width: 1200, height: 900 });
      await page.goto(path);
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect(violations.map((v) => `${path} ${theme} ${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
      await page.setViewportSize({ width: 360, height: 740 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${path} is too wide`).toBeLessThanOrEqual(360);
    }
  }
});
