import { expect, test } from '@playwright/test'
import { createProject } from '../../src/domain/project'
import { catalog, placeSample } from '../../src/catalog/catalog'
import { serializeProject } from '../../src/storage/format'

test('moves a linked dimension with the house and hides the plant legend with its layer', async ({ page }) => {
  const project = createProject(20_000, 30_000)
  const house = catalog.find(({ family }) => family === 'house')!
  const tree = catalog.find(({ family }) => family === 'tree')!
  project.shapes = [
    { ...placeSample(house, { x: 7000, y: 4000 }), id: 'my-house' },
    ...[9000, 12_000, 15_000].map((x) => placeSample(tree, { x, y: 16_000 })),
  ]
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({
    name: 'annotations.landplan.json', mimeType: 'application/json', buffer: Buffer.from(serializeProject(project)),
  })
  const drawing = page.getByLabel('Чертёж участка')
  const border = drawing.locator('.plot-shape rect')
  await expect(border).toBeVisible()
  const lot = (await border.boundingBox())!
  const object = (await drawing.locator('[data-shape-id="my-house"] rect').boundingBox())!
  await page.getByRole('button', { name: 'Размер', exact: true }).click()
  await page.mouse.click(lot.x + 1, lot.y + lot.height - 1)
  await page.mouse.click(object.x + 1, object.y + object.height - 1)
  await page.getByRole('button', { name: 'Применить размер' }).click()
  await expect(drawing.locator('.annotation-mark text')).toHaveText('4 м')

  await page.getByText('Слои', { exact: true }).click()
  await page.getByRole('button', { name: 'Дом', exact: true }).click()
  await page.getByText('Перенос и поворот', { exact: true }).click()
  await page.getByLabel('Сдвиг X').fill('2')
  await page.getByRole('button', { name: 'Применить преобразование' }).click()
  await expect(drawing.locator('.annotation-mark text')).toHaveText('6 м')

  await page.getByRole('button', { name: 'Печать', exact: true }).click()
  const print = page.getByRole('dialog', { name: 'Печать плана' })
  await expect(print.getByText('Дерево · 3 шт.')).toBeVisible()
  await print.getByRole('button', { name: 'Закрыть' }).click()
  await page.getByRole('checkbox', { name: 'Видимость слоя «Растения»' }).uncheck()
  await page.getByRole('button', { name: 'Печать', exact: true }).click()
  await expect(print.getByRole('link', { name: 'Скачать PDF' })).toBeVisible()
  await expect(print.getByText('Дерево · 3 шт.')).toHaveCount(0)
})
