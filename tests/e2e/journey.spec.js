import { test, expect, seedProgress } from './fixtures.js';

test('onboarding picks a track and target, then opens the journey', async ({ page }) => {
  await page.goto('#/');
  await page.getByRole('link', { name: 'Start my journey' }).first().click();
  await page.click('[data-role="mid"]');
  await expect(page.locator('[data-role="mid"]')).toHaveAttribute('aria-checked', 'true');
  await page.click('[data-action="onboard-next"]');
  await page.click('[data-action="pick-target"][data-id="palantir"]');
  await page.click('[data-action="onboard-next"]');
  await page.click('[data-action="onboard-finish"]');

  await expect(page.locator('.journey')).toBeVisible();
  await expect(page.locator('#station-loop h2')).toContainText('Palantir');
  await expect(page.locator('#stn-orientation')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('fde_role'))).toBe('"mid"');
  expect(await page.evaluate(() => localStorage.getItem('fde_target'))).toBe('"palantir"');
});

test('cancel discards track and company changes even after previewing them', async ({ page }) => {
  await seedProgress(page, { fde_role: 'mid', fde_target: 'palantir', fde_onboarded: true });
  await page.goto('#/journey');
  await page.click('#themeToggle');
  await page.click('[data-action="change-track"]');
  await page.click('[data-action="pick-role"][data-role="senior"]');
  await page.click('[data-action="onboard-next"]');
  await page.click('[data-action="pick-target"][data-id="databricks"]');
  await page.click('[data-action="onboard-next"]');
  await expect(page.locator('.onboard')).toContainText('Databricks');
  await page.click('[data-action="onboard-back"]');
  await expect(page.locator('[data-id="databricks"]')).toHaveAttribute('aria-checked', 'true');
  await page.click('[data-action="onboard-back"]');
  await page.getByRole('link', { name: 'Cancel' }).click();
  await expect(page).toHaveURL(/#\/$/);
  // The hash changes before rendering clears the unsaved onboarding selection.
  await expect(page.locator('.hero')).toBeVisible();
  expect(await page.evaluate(() => [localStorage.fde_role, localStorage.fde_target])).toEqual(['"mid"', '"palantir"']);
  await page.goto('#/start');
  await expect(page.locator('[data-role="mid"]')).toHaveAttribute('aria-checked', 'true');
  await page.click('[data-action="onboard-next"]');
  await expect(page.locator('[data-id="palantir"]')).toHaveAttribute('aria-checked', 'true');
});

test('leaving setup from a home track card discards the unfinished selection', async ({ page }) => {
  await page.goto('#/');
  await page.click('[data-action="home-pick"][data-role="senior"]');
  await expect(page.locator('[data-action="pick-target"]').first()).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/#\/$/);
  expect(await page.evaluate(() => localStorage.getItem('fde_role'))).toBeNull();
  await page.goto('#/start');
  await expect(page.locator('[data-action="pick-role"]').first()).toBeVisible();
});

test.describe('with a saved track', () => {
  test.beforeEach(async ({ page }) => {
    await seedProgress(page, { fde_role: 'mid', fde_onboarded: true });
  });

  test('reading every orientation lesson clears station 00', async ({ page }) => {
    await page.goto('#/journey');
    await page.locator('.next-up a', { hasText: 'Start reading' }).click();
    await expect(page.locator('.article')).toBeVisible();
    // keep clicking "continue" until the last lesson sends us back to the journey
    for (let guard = 0; !page.url().endsWith('#/journey'); guard++) {
      expect(guard, 'orientation should end within 20 lessons').toBeLessThan(20);
      const url = page.url();
      await page.click('[data-action="lesson-done"]');
      await page.waitForURL((u) => u.href !== url);
    }
    await expect(page.locator('.journey')).toBeVisible();
    await expect(page.locator('#station-orientation')).toHaveClass(/done/);
    await expect(page.locator('#station-mid-0')).toHaveClass(/current/);
  });

  test('ticking a milestone awards XP and survives a reload', async ({ page }) => {
    await page.goto('#/journey');
    await page.click('[data-action="toggle-station"][data-id="mid-0"]');
    const xpBefore = await page.locator('#xpPill').textContent();
    await page.locator('#stn-mid-0 .task').first().click();
    await expect(page.locator('#stn-mid-0 input[data-task]').first()).toBeChecked();
    await expect(page.locator('#xpPill')).not.toHaveText(xpBefore);
    await expect(page.locator('.toast')).toContainText('+50 XP');

    await page.reload();
    await page.click('[data-action="toggle-station"][data-id="mid-0"]');
    await expect(page.locator('#stn-mid-0 input[data-task]').first()).toBeChecked();
  });

  test('stations collapse and expand', async ({ page }) => {
    await page.goto('#/journey');
    await page.click('[data-action="expand-all"]');
    await expect(page.locator('#stn-mid-0')).toBeVisible();
    await page.click('[data-action="toggle-station"][data-id="mid-0"]');
    await expect(page.locator('#stn-mid-0')).toBeHidden();
  });

  test('every station links to real resources and portfolio projects', async ({ page }) => {
    await page.goto('#/journey');
    await page.click('[data-action="expand-all"]');
    const links = await page.locator('.resource-link').evaluateAll((as) => as.map((a) => a.href));
    expect(links.length).toBeGreaterThanOrEqual(10);
    for (const h of links) expect(h).toMatch(/^https:\/\//);
    expect(await page.locator('a[href^="#/labs/projects/"]').count()).toBeGreaterThanOrEqual(3);
  });

  test('switching track keeps earlier progress', async ({ page }) => {
    await page.goto('#/journey');
    await page.click('[data-action="toggle-station"][data-id="mid-0"]');
    await page.locator('#stn-mid-0 .task').first().click();
    const tasks = await page.evaluate(() => localStorage.getItem('fde_tasks'));
    await page.goto('#/start');
    await page.click('[data-role="senior"]');
    await page.click('[data-action="onboard-next"]');
    await page.click('[data-action="onboard-next"]');
    await page.click('[data-action="onboard-finish"]');
    await expect(page.locator('.journey')).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('fde_role'))).toBe('"senior"');
    expect(await page.evaluate(() => localStorage.getItem('fde_tasks'))).toBe(tasks);
  });
});

test('corrupt saved data does not break the app', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('fde_role', '"not-a-track"');
    localStorage.setItem('fde_tasks', '{not json');
  });
  await page.goto('#/journey');
  await expect(page.locator('.journey')).toBeVisible();
});

test.describe('scroll position', () => {
  const scrollY = (page) => page.evaluate(() => Math.round(window.scrollY));

  test('Back from a drill returns to the same place in the list, and a link opens at the top', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('#/labs/decomp');
    const card = page.locator('#app a[href^="#/labs/decomp/"]').last();
    await card.scrollIntoViewIfNeeded();
    const before = await scrollY(page);
    expect(before).toBeGreaterThan(200);
    await card.click(); // at once, before the delayed save

    await expect(page.locator('details.hint').first()).toBeAttached();
    expect(await scrollY(page)).toBe(0);
    await expect(page.locator('#main')).toBeFocused();

    await page.goBack();
    await expect(card).toBeInViewport();
    expect(await scrollY(page)).toBe(before);
    await expect(page.locator('#main')).toBeFocused();

    await page.goForward();
    await expect(page.locator('details.hint').first()).toBeAttached();
    expect(await scrollY(page)).toBe(0);
  });

  for (const route of ['#/journey', '#/labs/cases', '#/playbooks']) {
    test(`Back restores the position on ${route}`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 500 });
      await page.goto(route);
      await page.evaluate(() => window.scrollTo({ top: 120, behavior: 'instant' }));
      await expect.poll(() => page.evaluate(() => history.state?.scrollY)).toBe(120); // the delayed save
      await page.evaluate(() => { location.hash = '#/library'; });
      await expect(page.locator('#libList')).toBeVisible();
      expect(await scrollY(page)).toBe(0);
      await page.goBack();
      await expect.poll(() => scrollY(page)).toBe(120);
    });
  }
});
