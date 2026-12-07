import { expect, test } from '@playwright/test'
import { createProject } from '../../src/domain/project'
import { createObject } from '../../src/domain/scene'
import { serializeProject } from '../../src/storage/format'

test('marquee excludes hidden and locked layers and a group move undoes in one step', async ({ page }) => {
  const project = createProject(20_000, 30_000)
  project.shapes = [4, 6, 8, 10, 12].map((x, index) => createObject({
    id: `test-${index}`, kind: 'circle', center: { x: x * 1000, y: 8000 }, radiusMm: 500,
  }, index === 3 ? 'buildings' : index === 4 ? 'plants' : 'surfaces'))
  project.layers = project.layers.map((layer) => ({
    ...layer, visible: layer.id !== 'buildings', locked: layer.id === 'plants',
  }))
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({
    name: 'selection.landplan.json', mimeType: 'application/json', buffer: Buffer.from(serializeProject(project)),
  })
  const drawing = page.getByLabel('Чертёж участка')
  const plot = drawing.locator('.plot-shape rect')
  await expect(plot).toBeVisible()
  const bounds = (await plot.boundingBox())!
  const geometricWidth = Number(await plot.getAttribute('width'))
  await page.mouse.move(bounds.x + 2, bounds.y + 2)
  await page.mouse.down()
  await page.mouse.move(bounds.x + bounds.width - 3, bounds.y + bounds.height - 3, { steps: 4 })
  await page.mouse.up()
  await expect(page.getByRole('heading', { name: 'Выбрано: 3' })).toBeVisible()

  const first = drawing.locator('[data-shape-id="test-0"] circle')
  const before = (await first.boundingBox())!
  await page.getByText('Перенос и поворот', { exact: true }).click()
  await page.getByLabel('Сдвиг X').fill('2')
  await page.getByRole('button', { name: 'Применить преобразование' }).click()
  const after = (await first.boundingBox())!
  expect(after.x - before.x).toBeCloseTo(geometricWidth / 10, 2)
  await page.getByRole('button', { name: 'Отменить', exact: true }).click()
  expect((await first.boundingBox())!.x).toBeCloseTo(before.x)
  await expect(drawing.locator('[data-shape-id="test-3"]')).toHaveCount(0)
})

test('layer locks guard site geometry and new drawn figures', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Создать участок', exact: true }).click()
  await page.getByText('Слои', { exact: true }).click()
  await page.getByRole('checkbox', { name: 'Блокировка слоя «Участок»' }).check()
  await expect(page.getByRole('button', { name: 'Изменить контур', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Применить размеры', exact: true })).toHaveCount(0)
  await page.getByRole('checkbox', { name: 'Блокировка слоя «Покрытия»' }).check()
  await expect(page.getByRole('button', { name: 'Нарисовать', exact: true })).toBeDisabled()
  await expect(page.getByText('600 м²', { exact: true })).toBeVisible()
})
