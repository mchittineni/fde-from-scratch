import { test, expect } from './fixtures.js';

test('sections below the fold are visible when printed', async ({ page }) => {
  await page.emulateMedia({ media: 'print' });
  await page.goto('#/playbooks/palantir');
  const result = await page.evaluate(() => {
    const sections = [...document.querySelectorAll('.reveal')];
    return {
      total: sections.length,
      hidden: sections.filter((el) => Number(getComputedStyle(el).opacity) < 1).length,
    };
  });
  expect(result.total).toBeGreaterThan(0);
  expect(result.hidden).toBe(0);
});
