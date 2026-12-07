import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

test('undoes, redoes, restores and imports a project without replacing it on a bad file', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Создать участок' }).click()
  await page.getByLabel('Ширина участка').fill('15')
  await page.getByRole('button', { name: 'Применить размеры' }).click()
  await expect(page.getByText('450 м²', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Отменить' }).click()
  await expect(page.getByText('600 м²', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Повторить' }).click()
  await expect(page.getByText('450 м²', { exact: true })).toBeVisible()
  await expect(page.getByText('Сохранено', { exact: true })).toBeVisible()

  await page.reload()
  await page.getByRole('button', { name: 'Продолжить: План участка' }).click()
  await expect(page.getByText('450 м²', { exact: true })).toBeVisible()
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Сохранить в файл' }).click()
  const download = await pending
  expect(download.suggestedFilename()).toBe('План участка.landplan.json')
  const file = await readFile(await download.path())

  await page.getByLabel('Ширина участка').fill('10')
  await page.getByRole('button', { name: 'Применить размеры' }).click()
  const picker = page.locator('input[type=file]')
  await picker.setInputFiles({
    name: 'ошибка.landplan.json', mimeType: 'application/json', buffer: Buffer.from('{'),
  })
  await expect(page.getByRole('alert')).toContainText('повреждён')
  await expect(page.getByText('300 м²', { exact: true })).toBeVisible()
  await picker.setInputFiles({
    name: 'План участка.landplan.json', mimeType: 'application/json', buffer: file,
  })
  await expect(page.getByText('450 м²', { exact: true })).toBeVisible()
})

test('protects an open document across tabs and allows editing a separate copy', async ({ page, context }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Создать участок' }).click()
  await expect(page.getByText('Сохранено', { exact: true })).toBeVisible()

  const second = await context.newPage()
  await second.goto('/')
  await second.getByRole('button', { name: 'Продолжить: План участка' }).click()
  await expect(second.getByRole('status').filter({ hasText: 'Проект открыт в другой вкладке' })).toBeVisible()
  await second.getByRole('button', { name: 'Создать отдельную копию' }).click()
  await second.getByLabel('Ширина участка').fill('10')
  await second.getByRole('button', { name: 'Применить размеры' }).click()
  await expect(second.getByText('Сохранено', { exact: true })).toBeVisible()
  await expect(second.getByText('300 м²', { exact: true })).toBeVisible()
  await expect(page.getByText('600 м²', { exact: true })).toBeVisible()
})

test('keeps unsaved work in memory and allows download after a quota failure', async ({ page }) => {
  await page.addInitScript(() => {
    IDBObjectStore.prototype.put = function () {
      throw new DOMException('Quota exhausted', 'QuotaExceededError')
    }
  })
  const loggedError = page.waitForEvent('console', (message) =>
    message.type() === 'error' && message.text().includes('QuotaExceededError'),
  )
  await page.goto('/')
  await page.getByRole('button', { name: 'Создать участок' }).click()
  await expect(page.getByText('Ошибка — скачать копию', { exact: true })).toBeVisible()
  await loggedError
  await expect(page.getByText('600 м²', { exact: true })).toBeVisible()
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Сохранить в файл' }).click()
  expect((await pending).suggestedFilename()).toBe('План участка.landplan.json')
})
