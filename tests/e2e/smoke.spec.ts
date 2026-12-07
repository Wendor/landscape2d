import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test('creates the first-session plan, transfers it, and downloads a vector PDF', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Ширина участка').fill('20')
  await page.getByLabel('Длина участка').fill('30')
  await page.getByRole('button', { name: 'Создать участок', exact: true }).click()
  const drawing = page.getByLabel('Чертёж участка')
  const palette = page.getByRole('region', { name: 'Палитра объектов' })
  await page.getByRole('button', { name: 'Добавить объект' }).click()
  await palette.getByRole('button', { name: 'Дом', exact: true }).click()
  await drawing.click({ position: { x: 405, y: 170 } })
  await page.getByRole('button', { name: 'Добавить объект' }).click()
  await palette.getByRole('button', { name: 'Дерево', exact: true }).click()
  for (const [x, y] of [[455, 315], [500, 320], [535, 355]]) {
    await drawing.click({ position: { x, y } })
    if (x !== 535) await page.getByRole('button', { name: 'Разместить ещё' }).click()
  }

  await page.getByRole('button', { name: 'Нарисовать', exact: true }).click()
  await page.getByLabel('Фигура').selectOption('path')
  for (const [x, y] of [[3, 0.75], [3, 10], [5, 14]]) {
    await page.getByLabel('Координата X').fill(String(x))
    await page.getByLabel('Координата Y').fill(String(y))
    await page.getByRole('button', { name: 'Добавить точку' }).click()
  }
  await page.getByRole('button', { name: 'Завершить дорожку' }).click()
  await expect(drawing.locator('[data-shape-id]')).toHaveCount(5)

  const save = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Сохранить в файл' }).click()
  const file = await readFile(await (await save).path())
  await page.reload()
  await page.locator('input[type=file]').setInputFiles({
    name: 'first-session.landplan.json', mimeType: 'application/json', buffer: file,
  })
  await expect(drawing.locator('.walkway-mark')).toHaveCount(1)
  await expect(drawing.locator('.plant-symbol')).toHaveCount(3)

  await page.getByRole('button', { name: 'Печать', exact: true }).click()
  const exportPdf = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Скачать PDF' }).click()
  const pdf = await readFile(await (await exportPdf).path())
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')
})
