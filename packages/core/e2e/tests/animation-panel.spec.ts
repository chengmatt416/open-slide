import { expect, test } from '@playwright/test';
import {
  deleteSlide,
  duplicateSlide,
  editorCanvas,
  openSlide,
  pagePanel,
  readSlideSource,
} from './helpers';

test.describe('animation panel', () => {
  const slideId = 'anim-panel';

  test.afterEach(async ({ request }) => {
    await deleteSlide(request, slideId);
  });

  test('adds, edits and saves an element animation', async ({ page, request }) => {
    await duplicateSlide(request, 'edit-target', slideId);
    await openSlide(page, slideId);
    await expect(page.locator('[data-inspector-ready]')).toBeVisible();
    const panel = page.locator('aside[data-inspector-ui]');
    const headline = editorCanvas(page).getByText('Editable headline', { exact: true });

    await headline.click();
    await panel.getByRole('button', { name: 'Add Animation' }).click();
    await expect(headline).toHaveAttribute('data-animate', 'fade');
    await expect(headline).toBeVisible();

    await panel.getByRole('combobox', { name: 'Effect' }).click();
    await page.getByRole('option', { name: 'Fly in', exact: true }).click();
    await expect(headline).toHaveAttribute('data-animate', 'fly-in');

    await panel.getByRole('combobox', { name: 'Direction' }).click();
    await page.getByRole('option', { name: 'Left', exact: true }).click();
    await panel.getByRole('combobox', { name: 'Start' }).click();
    await page.getByRole('option', { name: 'After previous' }).click();
    await expect(headline).toHaveAttribute('data-animate', 'fly-in from=left trigger=after');

    await panel.getByRole('button', { name: 'Add animation' }).click();
    await expect(headline).toHaveAttribute('data-animate', 'fly-in from=left trigger=after; pulse');
    await panel.getByRole('button', { name: 'Play Pulse earlier' }).click();
    await expect(headline).toHaveAttribute('data-animate', 'pulse; fly-in from=left trigger=after');
    await panel.getByRole('button', { name: 'Remove Pulse' }).click();

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect
      .poll(() => readSlideSource(slideId))
      .toContain('data-animate="fly-in from=left trigger=after"');

    await page.keyboard.press('Escape');
    const list = pagePanel(page).locator('[data-page-animations]');
    await expect(list).toContainText('On open');
    await expect(list).toContainText('Fly in');
    await list.getByRole('button').first().click();
    await expect(panel.getByRole('combobox', { name: 'Effect' })).toContainText('Fly in');
  });
});
