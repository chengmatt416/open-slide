import { expect, test } from '@playwright/test';
import { editorCanvas, enterPlayMode, openSlide } from './helpers';

test.describe('data-animate', () => {
  test('plays entrances, motion and exits one click at a time', async ({ page }) => {
    await openSlide(page, 'animations', '?p=2');
    await expect(editorCanvas(page).getByText('Fly card')).toBeVisible();
    await expect(editorCanvas(page).getByText('Leaving')).toBeVisible();
    await openSlide(page, 'animations');
    await enterPlayMode(page);

    const stage = page.locator('[data-osd-current-page]');
    await page.keyboard.press('ArrowRight');
    await expect(stage.getByText('Animations page two')).toBeVisible();
    await expect(stage.getByText('Auto line')).toBeVisible();
    await expect(stage.getByText('Fly card')).toBeHidden();
    await expect(stage.getByText('Zoom badge')).toBeHidden();
    await expect(stage.getByText('Leaving')).toBeVisible();

    await page.keyboard.press('ArrowRight');
    await expect(stage.getByText('Fly card')).toBeVisible();
    await expect(stage.getByText('Zoom badge')).toBeVisible();
    await expect(stage.getByText('Mover')).toHaveCSS('translate', 'none');

    await page.keyboard.press('ArrowRight');
    await expect(stage.getByText('Mover')).toHaveCSS('translate', '200px');

    await page.keyboard.press('ArrowRight');
    await expect(stage.getByText('Leaving')).toBeHidden();

    await page.keyboard.press('ArrowRight');
    await expect(stage.getByText('Animations page three')).toBeVisible();

    await page.keyboard.press('ArrowLeft');
    await expect(stage.getByText('Animations page two')).toBeVisible();
    await expect(stage.getByText('Leaving')).toBeHidden();
    await expect(stage.getByText('Fly card')).toBeVisible();

    await page.keyboard.press('ArrowLeft');
    await expect(stage.getByText('Leaving')).toBeVisible();
    await expect(stage.getByText('Mover')).toHaveCSS('translate', '200px');
  });

  test('runs after the clicks of <Steps> on the same page', async ({ page }) => {
    await openSlide(page, 'animations', '?p=2');
    await enterPlayMode(page);
    const stage = page.locator('[data-osd-current-page]');
    await page.keyboard.press('ArrowRight');
    await expect(stage.getByText('Animations page three')).toBeVisible();
    await expect(stage.getByText('Animated line')).toBeHidden();

    await page.keyboard.press('ArrowRight');
    await expect(stage.getByText('Step line')).toBeVisible();
    await expect(stage.getByText('Animated line')).toBeHidden();

    await page.keyboard.press('ArrowRight');
    await expect(stage.getByText('Animated line')).toBeVisible();
  });
});
