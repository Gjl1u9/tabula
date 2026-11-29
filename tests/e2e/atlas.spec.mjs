import { test, expect } from '@playwright/test';

test.describe('Tabula v1.0 Reference Viewer E2E', () => {
  test('loads Atlas edition cleanly with zero console errors and enforces Spec-v1 chrome', async ({ page }) => {
    const errors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto('/');
    await expect(page.locator('.city-node')).toHaveCount(30);
    await expect(page.locator('.realm-group')).toHaveCount(4);

    // Single fit-to-frame button (no +/- zoom buttons) and no PART dropdown
    await expect(page.locator('#zoom-reset')).toBeVisible();
    await expect(page.locator('#zoom-in')).toHaveCount(0);
    await expect(page.locator('#zoom-out')).toHaveCount(0);
    await expect(page.locator('#part-select')).toHaveCount(0);
    await expect(page.locator('.canvas-controls')).toContainText('Links');
    await expect(page.locator('.canvas-controls')).toContainText('Direct');
    await expect(page.locator('.canvas-controls')).toContainText('Full');

    // 2-tier strength legend
    const key = page.locator('#weight-key');
    await expect(key).toContainText('Strong');
    await expect(key).toContainText('Weak');
    await expect(key).toContainText('Upstream');
    await expect(key).toContainText('Downstream');
    await expect(key).not.toContainText('Core');
    await expect(key).not.toContainText('Major');

    expect(errors).toEqual([]);
  });

  test('Plate edition removes decorative Fig. labels and decorative dashed rings', async ({ page }) => {
    await page.goto('/');
    await page.locator('.ed-btn[data-edition="plate"]').click();
    await expect(page.locator('body')).toHaveAttribute('data-edition', 'plate');

    const chapTexts = await page.locator('.city-chap').allTextContents();
    expect(chapTexts.some((t) => t.includes('Fig.'))).toBe(false);
    await expect(page.locator('.city-node circle[stroke-dasharray]')).toHaveCount(0);
  });

  test('Chapters directory renders static Part headings and Chapter 7 uses Primary / Referenced semantics', async ({ page }) => {
    await page.goto('/');
    await page.locator('#btn-chapters').click();

    const headings = await page.locator('#chap-list .chap-group-heading').allTextContents();
    expect(headings).toEqual([
      'Part I: A Tranquilizing Philosophy',
      'Part II: Quantum Dissidents',
      'Part III: The Great Enterprise',
    ]);

    await page.locator('#chap-list .lib-entry', { hasText: 'Chapter 7' }).click();
    await expect(page.locator('#ci-group')).toHaveText('Part II: Quantum Dissidents');
    await expect(page.locator('#ci-primary-list .lean-row')).toHaveCount(2);
    await expect(page.locator('#ci-referenced-list .lean-row')).toHaveCount(4);
    await expect(page.locator('.city-node.lib-primary')).toHaveCount(2);
    await expect(page.locator('.city-node.lib-referenced circle[stroke-dasharray]')).toHaveCount(4);
  });

  test('Concept folio collapses relation accordions by default, handles optional excerpts, and persists Read state', async ({ page }) => {
    await page.goto('/');

    // Open node WITHOUT excerpt via quick search
    await page.locator('#btn-search').click();
    await page.locator('#quick-search-input').fill('原始導航波'); // only de-broglie-1927, which has no excerpt
    await page.locator('.qs-item').first().click();
    await expect(page.locator('#ev-quote-wrap')).not.toBeVisible();
    await expect(page.locator('#ev-verified')).not.toBeVisible();

    // Open node WITH excerpt via quick search
    await page.locator('#btn-search').click();
    await page.locator('#quick-search-input').fill('貝爾定理');
    await page.locator('.qs-item').first().click();

    await expect(page.locator('#ev-part-btn')).toHaveCount(0);
    await expect(page.locator('#ev-quote-wrap')).toBeVisible();
    await expect(page.locator('#ev-verified')).toBeVisible();

    // All three accordions must be collapsed and hidden by default
    await expect(page.locator('#ev-up-list')).not.toBeVisible();
    await expect(page.locator('#ev-down-list')).not.toBeVisible();
    await expect(page.locator('#ev-chap-list')).not.toBeVisible();

    // Clicking Chapters expands only Chapters
    await page.locator('#acc-btn-chap').click();
    await expect(page.locator('#ev-chap-list')).toBeVisible();
    await expect(page.locator('#ev-up-list')).not.toBeVisible();
    await expect(page.locator('#ev-down-list')).not.toBeVisible();

    // Toggle Read and confirm persistence after reload
    await page.locator('#btn-mark-read').click();
    await expect(page.locator('#btn-mark-read')).toHaveClass(/is-read/);
    await expect(page.locator('#read-count')).toHaveText('1 / 30');

    await page.reload();
    await expect(page.locator('#read-count')).toHaveText('1 / 30');
  });

  test('Figure profile collapses Associated Concepts and Connected Figures by default and expands on click', async ({ page }) => {
    await page.goto('/');
    await page.locator('#btn-people').click();
    await page.locator('#people-grid .p-card', { hasText: 'John Stewart Bell' }).click();

    await expect(page.locator('#p-events')).not.toBeVisible();
    await expect(page.locator('#p-peers')).not.toBeVisible();

    await page.locator('#acc-btn-p-events').click();
    await expect(page.locator('#p-events')).toBeVisible();
    await expect(page.locator('#p-peers')).not.toBeVisible();

    await page.locator('#acc-btn-p-peers').click();
    await expect(page.locator('#p-peers')).toBeVisible();
  });

  test('Shortcuts modal opens via ? and closes via Escape', async ({ page }) => {
    await page.goto('/');
    await page.keyboard.press('?');
    await expect(page.locator('#shortcuts-modal')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#shortcuts-modal')).not.toBeVisible();
  });
});
