import { expect, test } from '@playwright/test'
import { createProject, setPlot } from '../../src/domain/project'
import { createObject } from '../../src/domain/scene'
import { serializeProject } from '../../src/storage/format'

test('draws an arc line, edits its bend and persists across reload', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Создать участок' }).click()
  await page.getByRole('button', { name: 'Нарисовать', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Дуга' }).click()

  const drawing = page.getByLabel('Чертёж участка')
  const plotBox = (await drawing.locator('.plot-shape rect').boundingBox())!
  await page.mouse.click(plotBox.x + plotBox.width * 0.2, plotBox.y + plotBox.height * 0.5)
  await page.mouse.click(plotBox.x + plotBox.width * 0.7, plotBox.y + plotBox.height * 0.5)
  await page.mouse.click(plotBox.x + plotBox.width * 0.45, plotBox.y + plotBox.height * 0.35)

  await expect(drawing.locator('[data-shape-id] path.open-shape')).toHaveCount(1)
  await expect(page.getByText('Сохранено', { exact: true })).toBeVisible()

  await page.reload()
  await page.getByRole('button', { name: 'Продолжить: План участка' }).click()
  await expect(drawing.locator('[data-shape-id] path.open-shape')).toHaveCount(1)
})

test('splits a shape with an arc knife', async ({ page }) => {
  const project = createProject(20_000, 30_000)
  project.shapes = [
    createObject({ id: 'lawn-1', kind: 'rectangle', origin: { x: 4000, y: 6000 }, widthMm: 10_000, lengthMm: 10_000, angle: 0 }),
  ]
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({
    name: 'arc-split.landplan.json',
    mimeType: 'application/json',
    buffer: Buffer.from(serializeProject(project)),
  })

  const drawing = page.getByLabel('Чертёж участка')
  await page.getByRole('button', { name: 'Нож — разрез' }).click()
  await page.getByRole('region', { name: 'Параметры инструмента' }).getByRole('button', { name: 'Дугой' }).click()

  const rectBox = (await drawing.locator('[data-shape-id="lawn-1"] rect').boundingBox())!
  await page.mouse.click(rectBox.x - 15, rectBox.y + rectBox.height / 2)
  await page.mouse.click(rectBox.x + rectBox.width + 15, rectBox.y + rectBox.height / 2)
  await page.mouse.click(rectBox.x + rectBox.width / 2, rectBox.y + rectBox.height * 0.25)

  await expect(drawing.locator('.topology-preview path')).toHaveCount(2)
  await page.getByRole('button', { name: 'Подтвердить разрез' }).click()
  await expect(drawing.locator('[data-shape-id] path')).toHaveCount(2)
})

test('performs union, split by shape and offset on overlapping shapes', async ({ page }) => {
  const project = createProject(20_000, 30_000)
  project.shapes = [
    { ...createObject({ id: 'r1', kind: 'rectangle', origin: { x: 2000, y: 4000 }, widthMm: 6000, lengthMm: 6000, angle: 0 }), name: 'Зона А' },
    { ...createObject({ id: 'r2', kind: 'rectangle', origin: { x: 5000, y: 7000 }, widthMm: 6000, lengthMm: 6000, angle: 0 }), name: 'Зона Б' },
  ]
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({
    name: 'boolean.landplan.json',
    mimeType: 'application/json',
    buffer: Buffer.from(serializeProject(project)),
  })

  const drawing = page.getByLabel('Чертёж участка')
  await page.getByRole('button', { name: 'Зона А', exact: true }).click()
  await page.getByRole('button', { name: 'Зона Б', exact: true }).click({ modifiers: ['Shift'] })
  await page.getByRole('button', { name: 'Разделить по контуру' }).click()
  await expect(drawing.locator('[data-shape-id]')).toHaveCount(3)

  await page.getByRole('button', { name: 'Отменить', exact: true }).click()
  await expect(drawing.locator('[data-shape-id]')).toHaveCount(2)

  await page.getByRole('button', { name: 'Зона А', exact: true }).click()
  await page.getByRole('button', { name: 'Зона Б', exact: true }).click({ modifiers: ['Shift'] })
  await page.getByRole('button', { name: 'Объединить выбранные' }).click()
  await expect(drawing.locator('[data-shape-id]')).toHaveCount(1)

  await page.getByText('Отступ контура (Offset)', { exact: true }).click()
  await page.getByRole('button', { name: 'Наружу' }).click()
  await expect(drawing.locator('[data-shape-id]')).toHaveCount(2)
})

test('joins two overlapping walkways from the selection controls and restores the joined contour', async ({ page }) => {
  const project = createProject(20_000, 30_000)
  project.shapes = [4_000, 8_000].map((x, index) => ({
    ...createObject({
      id: `walkway-${index}`, kind: 'line', vertices: [
        { id: `start-${index}`, x, y: 10_000, bendMm: index ? -2_000 : 2_000 },
        { id: `end-${index}`, x: x + 4_000, y: 10_000 },
      ],
    }),
    family: 'path',
    name: `Дорожка ${index + 1}`,
    pathWidthMm: 1200,
  }))
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({
    name: 'overlapping-walkways.landplan.json',
    mimeType: 'application/json',
    buffer: Buffer.from(serializeProject(project)),
  })

  await page.getByRole('button', { name: 'Дорожка 1', exact: true }).click()
  await page.getByRole('button', { name: 'Дорожка 2', exact: true }).click({ modifiers: ['Shift'] })
  await page.getByRole('button', { name: 'Объединить выбранные' }).click()
  const drawing = page.getByLabel('Чертёж участка')
  await expect(drawing.locator('[data-shape-id]')).toHaveCount(1)
  await expect(page.getByRole('status').filter({ hasText: 'Сохранено' })).toBeVisible()

  await page.reload()
  await page.getByRole('button', { name: 'Продолжить: План участка' }).click()
  await expect(drawing.locator('[data-shape-id="walkway-0"] polygon')).toHaveCount(1)
})

test('aligns, flips, selects similar, accepts direct keyboard input, measures with ruler, drags guides and shows edge lengths', async ({ page }) => {
  const project = setPlot(createProject(20_000, 30_000), {
    id: 'poly-plot',
    kind: 'polygon',
    vertices: [
      { id: 'pv1', x: 0, y: 0 },
      { id: 'pv2', x: 20_000, y: 0 },
      { id: 'pv3', x: 20_000, y: 24_000 },
      { id: 'pv4', x: 0, y: 24_000 },
    ],
  })
  project.shapes = [
    { ...createObject({ id: 'b1', kind: 'rectangle', origin: { x: 2000, y: 2000 }, widthMm: 3000, lengthMm: 2000, angle: 0 }, 'buildings'), name: 'Блок 1', family: 'house' },
    { ...createObject({ id: 'b2', kind: 'rectangle', origin: { x: 8000, y: 9000 }, widthMm: 4000, lengthMm: 3000, angle: 0 }, 'buildings'), name: 'Блок 2', family: 'house' },
  ]
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({
    name: 'layout024.landplan.json',
    mimeType: 'application/json',
    buffer: Buffer.from(serializeProject(project)),
  })

  const drawing = page.getByLabel('Чертёж участка')
  await expect(drawing.locator('.side-length-text').first()).toBeVisible()

  await page.getByRole('button', { name: 'Блок 1', exact: true }).click()
  await page.getByRole('button', { name: 'Выбрать похожие' }).click()
  await expect(page.getByRole('heading', { name: 'Выбрано: 2' })).toBeVisible()
  await page.getByRole('button', { name: 'По левому краю' }).click()
  await page.getByRole('button', { name: 'Отразить ↔' }).click()

  await page.getByRole('button', { name: 'Нарисовать', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Прямоугольник' }).click()
  const plotBox = (await drawing.locator('.plot-shape polygon').boundingBox())!
  await page.mouse.click(plotBox.x + plotBox.width * 0.2, plotBox.y + plotBox.height * 0.7)
  await page.keyboard.type('6 x 8')
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Ширина, м')).toHaveValue('6')
  await expect(page.getByLabel('Длина, м')).toHaveValue('8')

  await page.keyboard.press('Escape')
  await page.keyboard.press('KeyR')
  await expect(page.locator('.mode-pill')).toHaveText('Рулетка')
  await page.mouse.click(plotBox.x + plotBox.width * 0.25, plotBox.y + plotBox.height * 0.3)
  await page.mouse.click(plotBox.x + plotBox.width * 0.55, plotBox.y + plotBox.height * 0.3)
  await expect(drawing.locator('.measure-ruler-line')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')

  const topRuler = page.locator('.ruler-top')
  const rulerBox = (await topRuler.boundingBox())!
  await page.mouse.move(rulerBox.x + rulerBox.width / 2, rulerBox.y + rulerBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(rulerBox.x + rulerBox.width / 2, rulerBox.y + 120, { steps: 4 })
  await page.mouse.up()
  await expect(drawing.locator('.user-guide-line')).toHaveCount(1)
})
