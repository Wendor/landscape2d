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
  expect(download.suggestedFilename()).toBe('План участка.landplan')
  const file = await readFile(await download.path())
  expect(file[0]).toBe(0x50)
  expect(file[1]).toBe(0x4b)

  await page.getByLabel('Ширина участка').fill('10')
  await page.getByRole('button', { name: 'Применить размеры' }).click()
  const picker = page.locator('input[type=file]')
  await picker.setInputFiles({
    name: 'ошибка.landplan.json', mimeType: 'application/json', buffer: Buffer.from('{'),
  })
  await expect(page.getByRole('alert')).toContainText('повреждён')
  await expect(page.getByText('300 м²', { exact: true })).toBeVisible()
  await picker.setInputFiles({
    name: 'План участка.landplan', mimeType: 'application/octet-stream', buffer: file,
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
  expect((await pending).suggestedFilename()).toBe('План участка.landplan')
})

test('opens compressed .landplan files via global Drag-and-Drop and keeps open project on error', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Создать участок' }).click()
  await page.getByLabel('Ширина участка').fill('18')
  await page.getByRole('button', { name: 'Применить размеры' }).click()
  await expect(page.getByText('540 м²', { exact: true })).toBeVisible()

  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Сохранить в файл' }).click()
  const archiveBytes = await readFile(await (await downloadPromise).path())

  await page.getByLabel('Ширина участка').fill('12')
  await page.getByRole('button', { name: 'Применить размеры' }).click()
  await expect(page.getByText('360 м²', { exact: true })).toBeVisible()

  const badTransfer = await page.evaluateHandle(() => {
    const dt = new DataTransfer()
    dt.items.add(new File(['{bad-json'], 'broken.landplan.json', { type: 'application/json' }))
    return dt
  })
  await page.dispatchEvent('body', 'dragenter', { dataTransfer: badTransfer })
  await expect(page.locator('.file-drop-overlay')).toBeVisible()
  await page.dispatchEvent('body', 'drop', { dataTransfer: badTransfer })
  await expect(page.locator('.file-drop-overlay')).toHaveCount(0)
  await expect(page.getByRole('alert')).toContainText('повреждён')
  await expect(page.getByText('360 м²', { exact: true })).toBeVisible()

  const validTransfer = await page.evaluateHandle((bytes) => {
    const dt = new DataTransfer()
    dt.items.add(new File([new Uint8Array(bytes)], 'restored.landplan', { type: 'application/octet-stream' }))
    return dt
  }, Array.from(archiveBytes))
  await page.dispatchEvent('body', 'dragenter', { dataTransfer: validTransfer })
  await expect(page.locator('.file-drop-overlay')).toBeVisible()
  await page.dispatchEvent('body', 'drop', { dataTransfer: validTransfer })
  await expect(page.getByText('540 м²', { exact: true })).toBeVisible()
})
