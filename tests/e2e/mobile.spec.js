import { test, expect, ROUTES, seedProgress } from './fixtures.js';

// Compare with the configured width: in mobile emulation window.innerWidth grows with overflowing content.
async function expectNoSidewaysScroll(page) {
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBeLessThanOrEqual(page.viewportSize().width);
}

for (const width of [412, 390, 360, 320]) {
  test.describe(`mobile layout has no horizontal scroll at ${width}px`, () => {
    test.use({ viewport: { width, height: 839 } });
    for (const route of ROUTES) {
      test(route, async ({ page }) => {
        await page.goto(route);
        await expect(page.locator('#app h1').first()).toBeVisible();
        await expectNoSidewaysScroll(page);
      });
    }
  });
}

// The journey renders its route map only once a track is saved, so check that state too.
test('mobile journey with a saved track has no horizontal scroll', async ({ page }) => {
  await seedProgress(page, { fde_role: 'mid', fde_onboarded: true });
  await page.goto('#/journey');
  await expect(page.locator('.dg-transit')).toBeVisible();
  await expectNoSidewaysScroll(page);
});

test('mobile tab bar navigates', async ({ page }) => {
  await page.goto('#/');
  await expect(page.locator('#tabbar')).toBeVisible();
  await page.locator('#tabbar').getByRole('link', { name: /Labs/ }).click();
  await expect(page).toHaveURL(/#\/labs$/);
});
