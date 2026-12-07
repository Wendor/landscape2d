import { expect, test } from '@playwright/test'

test('rulers follow the snapped point while drafting a site boundary', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Начертить по точкам' }).click()
  const drawing = page.getByLabel('Чертёж участка')
  await drawing.hover({ position: { x: 123, y: 81 } })
  const marker = drawing.locator('.drawing-draft .snap-marker')
  const top = page.locator('.ruler-top .ruler-cursor')
  const left = page.locator('.ruler-left .ruler-cursor')
  await expect(top).toHaveAttribute('x1', (await marker.getAttribute('cx'))!)
  await expect(left).toHaveAttribute('y1', (await marker.getAttribute('cy'))!)

  await page.getByLabel('Шаг').selectOption('1000')
  await page.getByRole('checkbox', { name: 'Привязка', exact: true }).uncheck()
  await drawing.hover({ position: { x: 123, y: 81 } })
  await expect(marker).toHaveCount(0)
  await expect(top).toHaveAttribute('x1', '123')
  await expect(left).toHaveAttribute('y1', '81')
})

test('draws and corrects an exact L-shaped site and saves the vertices', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Начертить по точкам' }).click()
  const x = page.getByLabel('Координата X')
  const y = page.getByLabel('Координата Y')
  for (const [a, b] of [[0, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10]]) {
    await x.fill(String(a))
    await y.fill(String(b))
    await page.getByRole('button', { name: 'Добавить точку' }).click()
  }
  await page.getByRole('button', { name: 'Замкнуть контур' }).click()
  await expect(page.getByText('64 м²', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Изменить контур' }).click()
  await page.getByLabel('Вершина').selectOption({ label: 'Вершина 3' })
  await y.fill('500 см')
  await page.getByRole('button', { name: 'Применить координаты' }).click()
  await expect(page.getByText('67 м²', { exact: true })).toBeVisible()
  await expect(page.getByText('Сохранено', { exact: true })).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Продолжить: План участка' }).click()
  await expect(page.getByText('67 м²', { exact: true })).toBeVisible()
})

test('places a circle using decimal coordinates with the grid and snapping independent', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Создать участок' }).click()
  await page.getByRole('checkbox', { name: 'Сетка', exact: true }).uncheck()
  await expect(page.getByRole('checkbox', { name: 'Привязка', exact: true })).toBeChecked()
  await page.getByRole('checkbox', { name: 'Привязка', exact: true }).uncheck()
  await page.getByRole('button', { name: 'Нарисовать', exact: true }).click()
  await page.getByLabel('Фигура').selectOption('circle')
  for (const x of ['2,35', '3,35']) {
    await page.getByLabel('Координата X').fill(x)
    await page.getByLabel('Координата Y').fill('-0,15')
    await page.getByRole('button', { name: 'Добавить точку' }).click()
  }
  await expect(page.getByLabel('Чертёж участка').locator('circle.shape-mark')).toHaveCount(1)
  await expect(page.getByText('Сохранено', { exact: true })).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Продолжить: План участка' }).click()
  await expect(page.getByLabel('Чертёж участка').locator('circle.shape-mark')).toHaveCount(1)
})

test('autosaves a circle drawn by dragging on the canvas', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Создать участок' }).click()
  await page.getByRole('button', { name: 'Нарисовать', exact: true }).click()
  await page.getByLabel('Фигура').selectOption('circle')
  const drawing = page.getByLabel('Чертёж участка')
  const box = (await drawing.locator('.plot-shape rect').boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 45, y, { steps: 4 })
  await page.mouse.up()

  await expect(drawing.locator('circle.shape-mark')).toHaveCount(1)
  await expect(page.getByText('Сохранено', { exact: true })).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Продолжить: План участка' }).click()
  await expect(drawing.locator('circle.shape-mark')).toHaveCount(1)
})
