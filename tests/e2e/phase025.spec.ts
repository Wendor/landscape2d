import { expect, test } from '@playwright/test'
import { createProject } from '../../src/domain/project'
import { createObject } from '../../src/domain/scene'
import { catalog, placeSample } from '../../src/catalog/catalog'
import { serializeProject } from '../../src/storage/format'

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==', 'base64')

test('cuts a hole with the upper object, shows net balance and restores the hole after reload', async ({ page }) => {
  const project = createProject(20000, 30000)
  project.shapes = [
    { ...createObject({ id: 'lawn', kind: 'rectangle', origin: { x: 1000, y: 1000 }, widthMm: 10000, lengthMm: 10000, angle: 0 }), name: 'Газон с вырезом', family: 'lawn' },
    { ...createObject({ id: 'house', kind: 'rectangle', origin: { x: 3000, y: 3000 }, widthMm: 4000, lengthMm: 3000, angle: 0 }, 'buildings'), name: 'Дом-резак', family: 'house' },
  ]
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({ name: 'holes.json', mimeType: 'application/json', buffer: Buffer.from(serializeProject(project)) })
  await page.getByRole('button', { name: 'Газон с вырезом', exact: true }).click()
  await page.getByRole('button', { name: 'Дом-резак', exact: true }).click({ modifiers: ['Shift'] })
  await page.getByRole('button', { name: 'Вычесть верхнюю фигуру' }).click()
  const hole = page.getByLabel('Чертёж участка').locator('[data-shape-id="lawn"] path.shape-mark')
  await expect(hole).toHaveAttribute('fill-rule', 'evenodd')
  expect((await hole.getAttribute('d'))?.match(/M/g)).toHaveLength(2)
  await page.getByRole('button', { name: 'Баланс территории', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Баланс по категориям' }).locator('tr').filter({ hasText: 'Газон' })).toContainText('88')
  await page.getByRole('dialog', { name: 'Баланс территории' }).getByRole('button', { name: 'Закрыть' }).click()
  await page.getByRole('button', { name: 'Отменить', exact: true }).click()
  await expect(page.locator('[data-shape-id="lawn"] rect')).toHaveCount(1)
  await page.getByRole('button', { name: 'Повторить', exact: true }).click()
  await expect(hole).toHaveCount(1)
  await expect(page.getByText('Сохранено', { exact: true })).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Продолжить: План участка' }).click()
  await expect(hole).toHaveAttribute('fill-rule', 'evenodd')
})

test('smooths a path and creates an editable planting row and grid with undo', async ({ page }) => {
  const project = createProject(20000, 30000)
  project.shapes = [
    { ...createObject({ id: 'axis', kind: 'line', vertices: [{ id: 'a', x: 2000, y: 5000 }, { id: 'b', x: 6000, y: 9000 }, { id: 'c', x: 10000, y: 5000 }] }), name: 'Ось посадки' },
    { ...placeSample(catalog.find(s => s.id === 'tree')!, { x: 14000, y: 10000 }), name: 'Образец дерева' },
  ]
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({ name: 'array.json', mimeType: 'application/json', buffer: Buffer.from(serializeProject(project)) })
  const drawing = page.getByLabel('Чертёж участка')
  await page.getByRole('button', { name: 'Ось посадки', exact: true }).click()
  await page.getByLabel('Плавная кривая (Безье)').check()
  await expect(drawing.locator('[data-shape-id="axis"] path')).toHaveAttribute('d', /C/)
  await page.getByRole('button', { name: 'Образец дерева', exact: true }).click({ modifiers: ['Shift'] })
  await page.getByText('Рядовая посадка / массив', { exact: true }).click()
  await page.getByLabel('Количество в ряду').fill('4')
  await page.getByRole('button', { name: 'Создать ряд вдоль линии' }).click()
  await expect(drawing.locator('[data-shape-id]')).toHaveCount(6)
  await page.getByRole('button', { name: 'Отменить', exact: true }).click()
  await expect(drawing.locator('[data-shape-id]')).toHaveCount(2)
  await page.getByRole('button', { name: 'Образец дерева', exact: true }).click()
  await page.getByText('Рядовая посадка / массив', { exact: true }).click()
  await page.getByRole('button', { name: 'Создать сетку' }).click()
  await expect(drawing.locator('[data-shape-id]')).toHaveCount(7)
})

test('uploads and calibrates a raster, locks it and restores its transform', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Создать участок' }).click()
  await page.getByText('Растровая подложка', { exact: true }).click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Загрузить подложку' }).click()
  await (await chooser).setFiles({ name: 'plan.png', mimeType: 'image/png', buffer: png })
  const raster = page.getByLabel('Чертёж участка').locator('image.raster-backdrop')
  await expect(raster).toHaveCount(1)
  const scale = page.getByLabel('Масштаб, мм/пиксель')
  const before = await scale.inputValue()
  const calibration = page.getByLabel('Калибровка подложки')
  const box = (await calibration.boundingBox())!
  await calibration.click({ position: { x: box.width * .3, y: box.height * .5 } })
  await calibration.click({ position: { x: box.width * .7, y: box.height * .5 } })
  await page.getByLabel('Известное расстояние, м').fill('15')
  await page.getByRole('button', { name: 'Калибровать по двум точкам' }).click()
  expect(await scale.inputValue()).not.toBe(before)
  await page.getByLabel('Поворот подложки, °').fill('30')
  await page.getByLabel('Поворот подложки, °').press('Tab')
  await page.getByLabel('Заблокировать подложку').check()
  await expect(scale).toBeDisabled()
  await expect(raster).toHaveAttribute('transform', /rotate\(-30 /)
  await expect(page.getByText('Сохранено', { exact: true })).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Продолжить: План участка' }).click()
  await expect(raster).toHaveAttribute('transform', /rotate\(-30 /)
})

test('filters the catalog and renames a custom sample', async ({ page }) => {
  const project = createProject(20000, 30000)
  project.samples = [{ ...placeSample(catalog[0], { x: 0, y: 0 }), name: 'Мой дом' }]
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({ name: 'catalog.json', mimeType: 'application/json', buffer: Buffer.from(serializeProject(project)) })
  await page.getByRole('button', { name: 'Добавить объект' }).click()
  const palette = page.getByRole('region', { name: 'Палитра объектов' })
  await palette.getByLabel('Категория каталога').selectOption('plants')
  await palette.getByLabel('Поиск в каталоге').fill('туя')
  await expect(palette.locator('.catalog-item')).toHaveCount(1)
  await expect(palette.getByRole('button', { name: 'Туя Смарагд', exact: true })).toBeVisible()
  await palette.getByLabel('Поиск в каталоге').fill('')
  await palette.getByLabel('Категория каталога').selectOption('custom')
  await palette.getByRole('button', { name: 'Переименовать образец «Мой дом»' }).click()
  await palette.getByLabel('Название образца').fill('Дом 6×8')
  await palette.getByRole('button', { name: 'Сохранить имя' }).click()
  await expect(palette.getByRole('button', { name: 'Дом 6×8', exact: true })).toBeVisible()
})
