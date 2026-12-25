import { test, expect, seedProgress } from './fixtures.js';

// Press a button with the keyboard, as a keyboard user would.
const press = async (page, action) => {
  await page.locator(`[data-action="${action}"]`).focus();
  await page.keyboard.press('Enter');
};

test.describe('keyboard focus survives a redraw', () => {
  test('simulator moves to the next stage, the debrief and a new run', async ({ page }) => {
    await page.goto('#/labs/simulator/sim_airgap_bank');
    const first = await page.locator('h2[data-step]').textContent();
    await page.locator('[data-key="choice-0"]').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-action="sim-next"]')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('h2[data-step]')).toBeFocused();
    await expect(page.locator('h2[data-step]')).not.toHaveText(first);

    while (await page.locator('.choice').count()) {
      await page.locator('[data-key="choice-0"]').focus();
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
    }
    await expect(page.getByText('Mission debrief')).toBeFocused();
    await press(page, 'sim-restart');
    await expect(page.locator('h2[data-step]')).toBeFocused();
  });

  test('diagnostic keeps Skip and Back, and uses the question when they are disabled', async ({ page }) => {
    await page.goto('#/labs/diagnostic');
    await press(page, 'quiz-next');
    await expect(page.locator('[data-action="quiz-next"]')).toBeFocused();
    await press(page, 'quiz-prev');
    await expect(page.locator('[data-action="quiz-prev"]')).toBeDisabled();
    await expect(page.locator('#qText')).toBeFocused();
  });

  test('onboarding moves to the heading of each step', async ({ page }) => {
    await page.goto('#/start');
    for (const heading of ['Who do you want to deploy for?', 'Your route is ready.']) {
      await press(page, 'onboard-next');
      await expect(page.getByRole('heading', { name: heading })).toBeFocused();
    }
    await press(page, 'onboard-back');
    await expect(page.getByRole('heading', { name: 'Who do you want to deploy for?' })).toBeFocused();
  });

  test('decomp drill moves to the twist and keeps Reset', async ({ page }) => {
    await page.goto('#/labs/decomp/d1');
    await press(page, 'drill-twist');
    await expect(page.locator('.twist .dilemma')).toBeFocused();
    await press(page, 'drill-reset');
    await expect(page.locator('[data-action="drill-reset"]')).toBeFocused();
  });

  test('decomp drill keeps Mark drill complete and Clear notes, also with the twist open', async ({ page }) => {
    page.on('dialog', (dialog) => dialog.accept());
    await page.goto('#/labs/decomp/d1');
    for (const twist of [false, true]) {
      if (twist) await press(page, 'drill-twist');
      for (const action of ['drill-complete', 'drill-clear']) {
        await press(page, action);
        await expect(page.locator(`[data-action="${action}"]`)).toBeFocused();
      }
    }
  });

  test('journey keeps Expand all and Collapse all', async ({ page }) => {
    await seedProgress(page, { fde_role: 'mid', fde_onboarded: true });
    await page.goto('#/journey');
    for (const action of ['expand-all', 'collapse-all']) {
      await press(page, action);
      await expect(page.locator(`[data-action="${action}"]`)).toBeFocused();
    }
  });
});
