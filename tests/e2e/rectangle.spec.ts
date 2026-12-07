import { expect, test } from '@playwright/test'

test('creates a measured plan and keeps geometry independent of the view', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Ширина участка').fill('20')
  await page.getByLabel('Длина участка').fill('30')
  await page.getByRole('button', { name: 'Создать участок' }).click()

  const area = page.getByText('600 м²', { exact: true })
  const zoom = page.getByLabel('Масштаб просмотра')
  await expect(area).toBeVisible()
  await expect(zoom).toHaveText('100 %')
  await page.getByRole('button', { name: 'Увеличить масштаб' }).click()
  await expect(zoom).toHaveText('125 %')
  await expect(area).toBeVisible()

  await page.getByLabel('Ширина участка').fill('0')
  await page.getByRole('button', { name: 'Применить размеры' }).click()
  await expect(page.getByRole('alert')).toContainText('больше нуля')
  await expect(area).toBeVisible()
  await page.getByLabel('Ширина участка').fill('15 м')
  await page.getByRole('button', { name: 'Применить размеры' }).click()
  await expect(page.getByText('450 м²', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Показать весь участок' }).click()
  await expect(zoom).toHaveText('100 %')
})

test('pans by holding Space or by turning on the visible pan tool', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Создать участок' }).click()
  const drawing = page.getByLabel('Чертёж участка')
  const plot = drawing.locator('rect')
  await expect(plot).toBeVisible()
  const before = (await plot.boundingBox())!
  const x = before.x + before.width / 2
  const y = before.y + before.height / 2

  await page.locator('.brand').click()
  await page.keyboard.down('Space')
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 40, y + 20)
  await page.mouse.up()
  await page.keyboard.up('Space')
  const moved = (await plot.boundingBox())!
  expect(moved.x - before.x).toBeCloseTo(40)
  expect(moved.y - before.y).toBeCloseTo(20)

  await page.getByRole('button', { name: 'Перемещать вид' }).click()
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x - 30, y + 10)
  await page.mouse.up()
  const end = (await plot.boundingBox())!
  expect(end.x - moved.x).toBeCloseTo(-30)
  expect(end.y - moved.y).toBeCloseTo(10)
})
