import { test, expect } from './fixtures.js';

for (const scheme of ['dark', 'light']) {
  test.describe(`header layout (${scheme})`, () => {
    test.use({ colorScheme: scheme });

    for (const width of [861, 900, 960, 980]) {
      test(`desktop navigation and header controls fit at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.goto('#/');
        await expect(page.locator('#app h1').first()).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        await expect(page.locator('#primaryNav')).toBeVisible();
        await expect(page.locator('#tabbar')).toBeHidden();

        const controls = page.locator('.header .brand, #primaryNav a, .header-right > *');
        expect(await controls.count()).toBeGreaterThan(3);
        for (const control of await controls.all()) {
          await expect(control).toBeVisible();
          const bounds = await control.boundingBox();
          expect(bounds.x).toBeGreaterThanOrEqual(0);
          expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      });
    }
  });
}
