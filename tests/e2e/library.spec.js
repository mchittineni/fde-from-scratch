import { diagnosticQuestions } from '../../src/data/diagnostic.js';
import { resources } from '../../src/data/resources.js';
import { test, expect, seedProgress } from './fixtures.js';

test('library lists every resource and filters by topic and price', async ({ page }) => {
  await page.goto('#/library');
  const all = await page.locator('#libList .lib-card').count();
  expect(all).toBeGreaterThanOrEqual(50);

  await page.click('[data-action="lib-topic"][data-topic="ai"]');
  const ai = await page.locator('#libList .lib-card').count();
  expect(ai).toBeGreaterThan(0);
  expect(ai).toBeLessThan(all);

  await page.click('[data-action="lib-free"]');
  expect(await page.locator('#libList .lib-card').count()).toBeLessThanOrEqual(ai);
});

test('topic deep link preselects the filter', async ({ page }) => {
  await page.goto('#/library?t=security');
  await expect(page.locator('[data-topic="security"]')).toHaveAttribute('aria-pressed', 'true');
});

test('a diagnostic link opens the full skill list without the previous filters', async ({ page }) => {
  await seedProgress(page, {
    fde_diag_done: true,
    fde_quiz_answers: Object.fromEntries(diagnosticQuestions.map((q) => [
      q.id, q.options[q.pillar === 'client_diplomacy' ? 0 : 2].score
    ]))
  });
  await page.goto('#/library');
  const search = page.getByRole('searchbox', { name: 'Search the library' });
  const free = page.getByRole('button', { name: 'Free only' });
  const cards = page.locator('#libList .lib-card');
  await search.fill('terraform');
  await page.getByRole('button', { name: 'Start · from zero' }).click();
  await free.click();
  await page.goto('#/labs/diagnostic');
  await page.locator('a[href="#/library?t=diplomacy"]').click();

  await expect(page.getByRole('button', { name: 'Client & communication' })).toHaveAttribute('aria-pressed', 'true');
  await expect(search).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Any level' })).toHaveAttribute('aria-pressed', 'true');
  await expect(free).toHaveAttribute('aria-pressed', 'false');
  await expect(cards).toHaveCount(resources.filter((r) => r.topic === 'diplomacy').length);

  await search.fill('technical writing');
  await expect(cards).toHaveCount(1);
  await free.click();
  await expect(search).toHaveValue('technical writing');
  await expect(free).toHaveAttribute('aria-pressed', 'true');
  await expect(cards).toHaveCount(1);

  await page.goto('#/library?t=infra');
  await expect(search).toHaveValue('');
  await expect(free).toHaveAttribute('aria-pressed', 'false');
  await expect(cards).toHaveCount(resources.filter((r) => r.topic === 'infra').length);
});

test('marking a resource done is saved', async ({ page }) => {
  await page.goto('#/library');
  await page.locator('[data-action="toggle-resource"]').first().click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('fde_resources'))).toContain('true');
});

test('library links every field guide on GitHub', async ({ page }) => {
  await page.goto('#/library');
  const guides = page.locator('#field-guides .lib-card');
  expect(await guides.count()).toBeGreaterThanOrEqual(10);
  await expect(guides.first()).toContainText('Start here');
  for (const href of await guides.locator('a').evaluateAll((as) => as.map((a) => a.getAttribute('href')))) {
    expect(href).toMatch(/^https:\/\/github\.com\/mchittineni\/fde-from-scratch\/blob\/main\/docs\/guides\/[A-Z_]+\.md$/);
  }
});
