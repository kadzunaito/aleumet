import { test, expect } from '@playwright/test';

test('language, privacy, accessibility and missing-key state', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('combobox')).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('lang', 'kk');
  await expect(page.getByText('ЖИ серверде бапталмаған.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'РУС', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  await expect(page.getByRole('heading', { name: /Сложный текст\.\s*Простыми словами\./ })).toBeVisible();
  await page.getByRole('button', { name: 'Конфиденциальность', exact: true }).first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await page.locator('#source-text').fill('Заявление подаётся до 15 марта 2027 года. Размер выплаты составляет 25 000 тенге.');
  await page.getByLabel('Согласен отправить текст', { exact: false }).check();
  await expect(page.getByRole('button', { name: 'Объяснить простыми словами', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Увеличить текст' }).click();
  await expect(page.locator('#source-text')).toHaveCSS('font-size', '16px');
  await page.getByRole('button', { name: 'Очистить всё', exact: true }).click();
  await expect(page.locator('#source-text')).toHaveValue('');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('real TXT extraction, explicit consent, validation and no storage', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'РУС', exact: true }).click();
  const text = 'Заявление подаётся до 15 марта 2027 года. Размер выплаты составляет 25 000 тенге.';
  await page.locator('input[type=file]').setInputFiles({ name: 'notice.txt', mimeType: 'text/plain', buffer: Buffer.from(text) });
  await expect(page.getByRole('button', { name: 'Извлечь текст документа', exact: true })).toBeDisabled();
  await page.getByLabel('Согласен на временную обработку', { exact: false }).check();
  await page.getByRole('button', { name: 'Извлечь текст документа', exact: true }).click();
  await expect(page.locator('#source-text')).toHaveValue(text);
  await expect(page.getByText('Текст извлечён.', { exact: false })).toBeVisible();
  await page.reload();
  await expect(page.locator('#source-text')).toHaveValue('');
  await page.locator('input[type=file]').setInputFiles({ name: 'old.doc', mimeType: 'application/msword', buffer: Buffer.from(text) });
  await expect(page.getByRole('alert')).toContainText('PDF, DOCX немесе TXT');
});

// A labelled transport fixture exercises UI-only result controls without any
// paid provider call. Production never uses this fixture.
test('result tabs omit empty sections; compare, copy and download work', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.route('**/api/status', route => route.fulfill({ json: { ready: true, provider: 'openai', model: 'ui-test-only' } }));
  await page.route('**/api/simplify', async route => {
    expect(route.request().postDataJSON().consent).toBe(true);
    expect(route.request().postDataJSON()).not.toHaveProperty('level');
    await route.fulfill({ json: {
      title: 'Заявление', language: 'ru', level: 'standard', incomplete: false, warnings: [],
      sections: { simple: ['Подайте заявление до 15 марта 2027 года. Выплата — 25 000 тенге.'], summary: ['Срок подачи и сумма выплаты.'], keyPoints: [], terms: [], rights: [], deadlines: ['15 марта 2027 года; 25 000 тенге.'], steps: [] },
    } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'РУС', exact: true }).click();
  const original = 'Заявление подаётся до 15 марта 2027 года. Размер выплаты составляет 25 000 тенге.';
  await page.locator('#source-text').fill(original);
  await page.getByLabel('Согласен отправить текст', { exact: false }).check();
  await page.getByRole('button', { name: 'Объяснить простыми словами', exact: true }).click();
  await expect(page.getByRole('tab')).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Озвучить', exact: true })).toHaveCount(0);
  await expect(page.getByText('Согласен на передачу текста голосовой службе', { exact: false })).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'Что делать?' })).toHaveCount(0);
  await page.getByRole('tab', { name: 'Сроки и ограничения' }).click();
  await expect(page.getByRole('tabpanel')).toContainText('25 000 тенге');
  await page.getByRole('button', { name: 'Сравнить с оригиналом', exact: true }).click();
  await expect(page.locator('.original-source')).toHaveText(original);
  await page.getByRole('button', { name: 'Копировать', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Скопировано', exact: true })).toBeVisible();
  const clipboard = await page.evaluate(() => navigator.clipboard.readText());
  expect(clipboard).toContain('25 000 тенге');
  expect(clipboard).not.toContain('Права и обязанности');
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Скачать TXT', exact: true }).click();
  expect((await downloading).suggestedFilename()).toBe('AleumetAI-ru.txt');
  await page.getByRole('button', { name: 'Скрыть сравнение', exact: true }).click();
  await expect(page.locator('.comparison')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
