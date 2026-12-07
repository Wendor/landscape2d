import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { createProject } from '../../src/domain/project'
import { createObject } from '../../src/domain/scene'
import { serializeProject } from '../../src/storage/format'
import { unpackProjectArchive } from '../../src/storage/archive'

test('switches Dark/Light Studio theme and persists the choice across reload', async ({ page }) => {
  await page.goto('/')
  const root = page.locator('html')
  const windowTheme = page.locator('meta[name="theme-color"]')
  const toggle = page.getByRole('button', { name: 'Переключить тему' })
  await expect(root).toHaveAttribute('data-theme', 'dark')
  await expect(windowTheme).toHaveAttribute('content', '#323232')
  await toggle.click()
  await expect(root).toHaveAttribute('data-theme', 'light')
  await expect(windowTheme).toHaveAttribute('content', '#e4e7eb')
  await page.reload()
  await expect(root).toHaveAttribute('data-theme', 'light')
  await expect(windowTheme).toHaveAttribute('content', '#e4e7eb')
  await toggle.click()
  await expect(root).toHaveAttribute('data-theme', 'dark')
  await expect(windowTheme).toHaveAttribute('content', '#323232')
})

test('quantizes drawn lines strictly to the chosen snap step on canvas', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Создать участок' }).click()
  await page.getByLabel('Шаг').selectOption('1000')
  await page.getByRole('button', { name: 'Нарисовать', exact: true }).click()
  await page.getByLabel('Фигура').selectOption('line')

  const drawing = page.getByLabel('Чертёж участка')
  const box = (await drawing.locator('.plot-shape rect').boundingBox())!
  await page.mouse.move(box.x + box.width * 0.23, box.y + box.height * 0.37)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.68, box.y + box.height * 0.72, { steps: 6 })
  await page.mouse.up()

  await expect(drawing.locator('[data-shape-id] polyline')).toHaveCount(1)
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Сохранить в файл' }).click()
  const rawArchive = await readFile(await (await downloadPromise).path())
  const unpacked = await unpackProjectArchive(new Uint8Array(rawArchive))
  if (!unpacked.ok) throw new Error(unpacked.error)
  const line = unpacked.value.shapes[0]
  if (line.kind !== 'line') throw new Error('Expected line')
  for (const vertex of line.vertices) {
    expect(Math.abs(vertex.x % 1000)).toBe(0)
    expect(Math.abs(vertex.y % 1000)).toBe(0)
  }
})

test('selects the site plot directly and opens contour editing on double click', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Создать участок' }).click()
  const drawing = page.getByLabel('Чертёж участка')
  const plotRect = drawing.locator('.plot-shape rect')
  const box = (await plotRect.boundingBox())!

  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect(drawing.locator('.plot-shape')).toHaveClass(/plot-selected/)
  await expect(drawing.locator('[data-transform-handle="ne"]')).toBeVisible()

  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2)
  await expect(drawing.locator('.edit-vertex')).toHaveCount(4)
})

test('resizes and rotates an object directly on canvas with TransformBox and supports undo', async ({ page }) => {
  const project = createProject(20_000, 30_000)
  project.shapes = [
    createObject({ id: 'box-1', kind: 'rectangle', origin: { x: 4000, y: 8000 }, widthMm: 6000, lengthMm: 8000, angle: 0 }, 'buildings'),
  ]
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({
    name: 'transform.landplan.json',
    mimeType: 'application/json',
    buffer: Buffer.from(serializeProject(project)),
  })

  const drawing = page.getByLabel('Чертёж участка')
  const rect = drawing.locator('[data-shape-id="box-1"] rect')
  const rectBox = (await rect.boundingBox())!
  await page.mouse.click(rectBox.x + rectBox.width / 2, rectBox.y + rectBox.height / 2)

  const ne = drawing.locator('[data-transform-handle="ne"]')
  await expect(ne).toBeVisible()
  const neBox = (await ne.boundingBox())!
  await page.mouse.move(neBox.x + neBox.width / 2, neBox.y + neBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(neBox.x + 50, neBox.y - 40, { steps: 6 })
  await page.mouse.up()

  const widthAfter = Number((await page.getByLabel('Ширина, м').inputValue()).replace(',', '.'))
  expect(widthAfter).toBeGreaterThan(6)
  await expect(page.getByText('Сохранено', { exact: true })).toBeVisible()

  const rotate = drawing.locator('[data-transform-handle="rotate"]')
  const rotBox = (await rotate.boundingBox())!
  await page.mouse.move(rotBox.x + rotBox.width / 2, rotBox.y + rotBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(rotBox.x + 60, rotBox.y + 40, { steps: 6 })
  await page.mouse.up()

  const angleAfter = Number((await page.getByLabel('Угол, °').inputValue()).replace(',', '.'))
  expect(Math.abs(angleAfter)).toBeGreaterThan(5)
  expect(Math.abs(angleAfter)).toBeLessThan(90)

  await page.getByRole('button', { name: 'Отменить' }).click()
  await expect(page.getByLabel('Угол, °')).toHaveValue('0')
  await expect(page.getByText('Сохранено', { exact: true })).toBeVisible()

  await page.reload()
  await page.getByRole('button', { name: 'Продолжить: План участка' }).click()
  const savedBox = (await rect.boundingBox())!
  await page.mouse.click(savedBox.x + savedBox.width / 2, savedBox.y + savedBox.height / 2)
  expect(Number((await page.getByLabel('Ширина, м').inputValue()).replace(',', '.'))).toBe(widthAfter)
})

test('merges adjacent shapes directly on canvas via shared seam tool', async ({ page }) => {
  const project = createProject(20_000, 30_000)
  project.shapes = [
    createObject({ id: 'z1', kind: 'rectangle', origin: { x: 4000, y: 6000 }, widthMm: 2000, lengthMm: 2000, angle: 0 }),
    createObject({ id: 'z2', kind: 'rectangle', origin: { x: 6000, y: 6000 }, widthMm: 2000, lengthMm: 2000, angle: 0 }),
  ]
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({
    name: 'merge.landplan.json',
    mimeType: 'application/json',
    buffer: Buffer.from(serializeProject(project)),
  })

  const drawing = page.getByLabel('Чертёж участка')
  await page.getByRole('button', { name: 'Объединить фигуры' }).click()
  const seam = drawing.locator('.shared-seam').first()
  await expect(seam).toBeVisible()
  await seam.click()
  await expect(drawing.locator('[data-shape-id]')).toHaveCount(1)
})

test('splits a circle directly on canvas with the knife tool without opening subpanels', async ({ page }) => {
  const project = createProject(20_000, 30_000)
  project.shapes = [
    createObject({ id: 'pond', kind: 'circle', center: { x: 10_000, y: 15_000 }, radiusMm: 3000 }),
  ]
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({
    name: 'split.landplan.json',
    mimeType: 'application/json',
    buffer: Buffer.from(serializeProject(project)),
  })

  const drawing = page.getByLabel('Чертёж участка')
  const circle = drawing.locator('[data-shape-id="pond"] circle')
  const box = (await circle.boundingBox())!

  await page.getByRole('button', { name: 'Нож — разрез' }).click()
  await page.mouse.move(box.x - 20, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width + 20, box.y + box.height / 2, { steps: 6 })
  await page.mouse.up()

  await expect(drawing.locator('.topology-preview path')).toHaveCount(2)
  await page.getByRole('button', { name: 'Подтвердить разрез' }).click()
  await expect(drawing.locator('[data-shape-id] path')).toHaveCount(2)
})

test('inserts a vertex by clicking an edge and rounds a corner with the canvas fillet handle', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Создать участок' }).click()
  const drawing = page.getByLabel('Чертёж участка')
  const plotRect = drawing.locator('.plot-shape rect')
  const box = (await plotRect.boundingBox())!

  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2)
  await expect(drawing.locator('.edit-vertex')).toHaveCount(4)

  const v0 = (await drawing.locator('.edit-vertex').nth(0).boundingBox())!
  const v1 = (await drawing.locator('.edit-vertex').nth(1).boundingBox())!
  await page.mouse.click(v0.x + (v1.x - v0.x) * 0.3 + v0.width / 2, v0.y + v0.height / 2)
  await expect(drawing.locator('.edit-vertex')).toHaveCount(5)

  await drawing.locator('.edit-vertex').first().click()
  const fillet = drawing.locator('.fillet-handle')
  await expect(fillet).toBeVisible()
  const filletBox = (await fillet.boundingBox())!
  await page.mouse.move(filletBox.x + filletBox.width / 2, filletBox.y + filletBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(filletBox.x + 25, filletBox.y - 25, { steps: 6 })
  await page.mouse.up()

  await expect(drawing.locator('.plot-shape path')).toHaveCount(1)
})

test('hides duplicate grid labels when rulers are shown and selects objects when clicking their text label', async ({ page }) => {
  const project = createProject(20_000, 30_000)
  project.shapes = [
    { ...createObject({ id: 'house-1', kind: 'rectangle', origin: { x: 2000, y: 2000 }, widthMm: 6000, lengthMm: 8000, angle: 0 }, 'buildings'), name: 'Дом' },
  ]
  project.annotations = [
    { id: 'note-house', kind: 'text', text: 'Дом', position: { x: 4000, y: 5000 }, sizeMm: 4, angle: 0 },
  ]
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({
    name: 'label-select.landplan.json',
    mimeType: 'application/json',
    buffer: Buffer.from(serializeProject(project)),
  })

  const drawing = page.getByLabel('Чертёж участка')
  await expect(drawing.locator('.drawing-grid text')).toHaveCount(0)
  await expect(page.locator('.ruler-top text').first()).toBeVisible()

  await drawing.locator('[data-note-id="note-house"] text').click()
  await expect(page.getByRole('textbox', { name: 'Название' })).toHaveValue('Дом')
})

test('provides top quick actions, live sizing before placing a sample, flyout submenus and resizable right dock', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Создать участок' }).click()

  await page.getByRole('button', { name: 'Нарисовать', exact: true }).click()
  const drawMenu = page.getByRole('menu', { name: 'Фигуры для рисования' })
  await expect(drawMenu).toBeVisible()
  await expect(drawMenu.locator('svg')).toHaveCount(8)

  await page.getByRole('button', { name: 'Добавить объект', exact: true }).click()
  const palette = page.getByRole('region', { name: 'Палитра объектов' })
  await expect(palette).toBeVisible()
  await expect(page.getByRole('button', { name: 'Закрыть палитру' })).toHaveCount(0)
  await palette.getByRole('button', { name: 'Дом', exact: true }).click()

  await page.getByLabel('Ширина, м').fill('9')
  const drawing = page.getByLabel('Чертёж участка')
  const plotBox = (await drawing.locator('.plot-shape rect').boundingBox())!
  await page.mouse.click(plotBox.x + plotBox.width * 0.4, plotBox.y + plotBox.height * 0.4)
  await expect(page.getByLabel('Ширина, м')).toHaveValue('9')

  const optionsBar = page.getByRole('region', { name: 'Параметры инструмента' })
  await page.getByRole('button', { name: 'Копировать' }).click()
  await page.getByRole('button', { name: 'Вставить' }).click()
  await expect(drawing.locator('[data-shape-id]')).toHaveCount(2)
  await optionsBar.getByRole('button', { name: '+90°' }).click()
  await expect(page.getByLabel('Угол, °')).toHaveValue('90')
  await page.getByRole('button', { name: 'Вырезать' }).click()
  await expect(drawing.locator('[data-shape-id]')).toHaveCount(1)
  await page.getByRole('button', { name: 'Вставить' }).click()
  await expect(drawing.locator('[data-shape-id]')).toHaveCount(2)
  await drawing.click({ position: { x: 10, y: 10 }, force: true })
  await drawing.locator('[data-shape-id]').last().click()
  await page.keyboard.press('Backspace')
  await expect(drawing.locator('[data-shape-id]')).toHaveCount(1)

  const dock = page.getByRole('complementary', { name: 'Свойства участка' })
  const widthBefore = (await dock.boundingBox())!.width
  const resizer = page.getByRole('separator', { name: 'Ширина правой панели' })
  const resizerBox = (await resizer.boundingBox())!
  await page.mouse.move(resizerBox.x + resizerBox.width / 2, resizerBox.y + resizerBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(resizerBox.x - 60, resizerBox.y + resizerBox.height / 2, { steps: 4 })
  await page.mouse.up()
  const widthAfter = (await dock.boundingBox())!.width
  expect(widthAfter).toBeGreaterThan(widthBefore + 40)
})

test('renames the project inline, manages local projects and supports middle-mouse pan', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Создать участок' }).click()
  await page.getByRole('button', { name: 'План участка' }).click()
  const titleInput = page.getByRole('textbox', { name: 'Название проекта' })
  await titleInput.fill('Сад у сосен')
  await titleInput.press('Enter')
  await expect(page.getByRole('button', { name: 'Сад у сосен' })).toBeVisible()
  await expect(page.getByText('Сохранено', { exact: true })).toBeVisible()

  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Сохранить в файл' }).click()
  expect((await downloadPromise).suggestedFilename()).toBe('Сад у сосен.landplan')

  const drawing = page.getByLabel('Чертёж участка')
  const originXBefore = Number(await drawing.locator('.origin-point').getAttribute('cx'))
  const box = (await drawing.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down({ button: 'middle' })
  await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2 + 30, { steps: 4 })
  await page.mouse.up({ button: 'middle' })
  const originXAfter = Number(await drawing.locator('.origin-point').getAttribute('cx'))
  expect(originXAfter).toBeGreaterThan(originXBefore + 50)

  await page.getByRole('button', { name: 'Новый проект' }).click()
  await expect(page.getByRole('heading', { name: 'Новый участок' })).toBeVisible()
  await page.getByRole('button', { name: 'Создать участок' }).click()
  await expect(page.getByText('Сохранено', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Проекты' }).click()
  const dialog = page.getByRole('dialog', { name: 'Локальные проекты' })
  await expect(dialog.getByText('Сад у сосен')).toBeVisible()
  const row = dialog.locator('.project-row', { hasText: 'Сад у сосен' })
  await row.getByRole('button', { name: 'Открыть' }).click()
  await expect(page.getByRole('button', { name: 'Сад у сосен' })).toBeVisible()

  await page.getByRole('button', { name: 'Проекты' }).click()
  const secondRow = dialog.locator('.project-row', { hasText: 'План участка' })
  await secondRow.getByRole('button', { name: 'Удалить' }).click()
  await expect(dialog.locator('.project-row')).toHaveCount(1)
})

test('supports Russian-layout shortcuts via event.code, deletes notes on Backspace and toggles shortcuts help', async ({ page }) => {
  const project = createProject(20_000, 30_000)
  project.shapes = [
    createObject({ id: 's-1', kind: 'rectangle', origin: { x: 2000, y: 2000 }, widthMm: 4000, lengthMm: 4000, angle: 0 }, 'buildings'),
  ]
  project.annotations = [
    { id: 'n-1', kind: 'text', text: 'Беседка', position: { x: 12_000, y: 12_000 }, sizeMm: 4, angle: 0 },
  ]
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({
    name: 'ru-shortcuts.landplan.json',
    mimeType: 'application/json',
    buffer: Buffer.from(serializeProject(project)),
  })

  const drawing = page.getByLabel('Чертёж участка')
  await page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ф', code: 'KeyA', ctrlKey: true, bubbles: true, cancelable: true }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'с', code: 'KeyC', ctrlKey: true, bubbles: true, cancelable: true }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'м', code: 'KeyV', ctrlKey: true, bubbles: true, cancelable: true }))
  })
  await expect(drawing.locator('[data-shape-id]')).toHaveCount(2)

  await drawing.locator('[data-note-id="n-1"]').click()
  await page.keyboard.press('Backspace')
  await expect(drawing.locator('[data-note-id]')).toHaveCount(0)

  await page.keyboard.press('Shift+Slash')
  const helpDialog = page.getByRole('dialog', { name: 'Горячие клавиши' })
  await expect(helpDialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(helpDialog).toHaveCount(0)
})

test('customizes and disables plot background, draws ellipse and square, auto-applies on blur, toggles labels, uses eyedropper and rotates compass', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Создать участок' }).click()

  const drawing = page.getByLabel('Чертёж участка')
  await page.getByRole('checkbox', { name: 'Заливка фона' }).uncheck()
  await expect(drawing.locator('.plot-shape')).toHaveCSS('--object-fill', 'none')

  await expect(page.getByText('Сохранено', { exact: true })).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Продолжить: План участка' }).click()
  await expect(page.getByRole('checkbox', { name: 'Заливка фона' })).not.toBeChecked()
  await expect(drawing.locator('.plot-shape')).toHaveCSS('--object-fill', 'none')

  await page.getByRole('button', { name: 'Нарисовать', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Овал' }).click()
  const box = (await drawing.locator('.plot-shape rect').boundingBox())!
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.35, { steps: 5 })
  await page.mouse.up()
  await expect(drawing.locator('[data-shape-id] ellipse')).toHaveCount(1)

  const widthInput = page.getByLabel('Ширина, м')
  await widthInput.fill('7')
  await widthInput.blur()
  await expect(widthInput).toHaveValue('7')

  await page.getByRole('checkbox', { name: 'Подпись на объекте' }).check()
  await expect(drawing.locator('.shape-auto-label')).toHaveText('Овал')

  await page.getByRole('button', { name: 'Нарисовать', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Прямоугольник' }).click()
  await page.keyboard.down('Shift')
  await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.55)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.78, box.y + box.height * 0.65, { steps: 5 })
  await page.mouse.up()
  await page.keyboard.up('Shift')

  const sqW = await page.getByLabel('Ширина, м').inputValue()
  const sqL = await page.getByLabel('Длина, м').inputValue()
  expect(sqW).toBe(sqL)

  await page.getByRole('button', { name: 'Клумба' }).click()
  await drawing.locator('[data-shape-id] ellipse').click()
  await page.getByRole('button', { name: 'Пипетка стиля (I)' }).click()
  await drawing.locator('[data-shape-id] rect').click()
  await expect(drawing.locator('[data-shape-id]').first()).toHaveCSS('--object-fill', '#ebc2cf')

  await page.getByRole('button', { name: 'Компас севера' }).click()
  await expect(page.getByRole('button', { name: 'Компас севера' })).toHaveAttribute('title', /Север: 15°/)
})

test('aligns skewed corners, uses unified exit banner, supports cross-layer groups, world-space patterns, top labels and context menu', async ({ page }) => {
  const project = createProject(20_000, 30_000)
  const bed = {
    ...createObject({
      id: 'skewed-bed',
      kind: 'polygon',
      vertices: [
        { id: 'v1', x: 2000, y: 2000 },
        { id: 'v2', x: 7000, y: 2180 },
        { id: 'v3', x: 7150, y: 6000 },
        { id: 'v4', x: 1950, y: 5900 },
      ],
    }, 'surfaces'),
    name: 'Клумба',
    showLabel: true,
    style: { fill: '#b8d5a2', opacity: 0.85, pattern: 'grid' as const, stroke: '#3d7158', strokeMm: 0.35, strokeType: 'solid' as const },
  }
  const bush = {
    ...createObject({ id: 'bush-1', kind: 'circle', center: { x: 4500, y: 4000 }, radiusMm: 1000 }, 'plants'),
    name: 'Куст',
    plant: { species: 'Спирея', symbol: 'round' as const },
  }
  project.shapes = [bed, bush]
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({
    name: 'phase023.landplan.json', mimeType: 'application/json', buffer: Buffer.from(serializeProject(project)),
  })

  const drawing = page.getByLabel('Чертёж участка')
  await expect(drawing.locator('.shape-labels-layer .shape-auto-label')).toHaveText('Клумба')
  await expect(drawing.locator('pattern[patternTransform^="translate("]')).toHaveCount(1)

  await page.getByRole('region', { name: 'Слои' }).getByRole('button', { name: 'Клумба', exact: true }).click()
  await page.getByRole('button', { name: 'Править контур объекта' }).click()
  const exitBtn = page.getByRole('button', { name: 'Выйти из правки (Esc)' })
  await expect(exitBtn).toBeVisible()
  await page.getByRole('button', { name: 'Выровнять углы (90°)' }).click()
  await exitBtn.click()
  await expect(page.locator('.mode-banner')).toHaveCount(0)

  await page.getByRole('button', { name: 'Куст', exact: true }).click({ modifiers: ['Shift'] })
  await page.getByRole('button', { name: 'Сгруппировать' }).click()
  await expect(page.getByRole('button', { name: 'Группа 1', exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Видимость группы «Группа 1»' }).click()
  await expect(drawing.locator('[data-shape-id]')).toHaveCount(0)
  await page.getByRole('button', { name: 'Видимость группы «Группа 1»' }).click()
  await expect(drawing.locator('[data-shape-id]')).toHaveCount(2)

  await page.getByRole('button', { name: 'Видимость объекта «Куст»' }).click()
  await expect(drawing.locator('[data-shape-id]')).toHaveCount(1)
  await page.getByRole('button', { name: 'Видимость объекта «Куст»' }).click()

  await drawing.locator('[data-shape-id="skewed-bed"]').click({ button: 'right', position: { x: 15, y: 15 } })
  const menu = page.getByRole('menu', { name: 'Контекстное меню' })
  await expect(menu).toBeVisible()
  await menu.getByRole('menuitem', { name: /Разгруппировать/ }).click()
  await expect(page.getByRole('button', { name: 'Группа 1', exact: true })).toHaveCount(0)

  await page.getByRole('region', { name: 'Слои' }).getByRole('button', { name: 'Клумба', exact: true }).click()
  await page.getByRole('button', { name: 'Дублировать' }).click()
  await expect(drawing.locator('[data-shape-id]')).toHaveCount(3)
  await expect(drawing.locator('pattern[patternTransform="translate(0 0)"]')).toHaveCount(1)

  const stageBefore = await drawing.locator('.world-stage').getAttribute('transform')
  const box = (await drawing.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down({ button: 'middle' })
  await page.mouse.move(box.x + box.width / 2 + 50, box.y + box.height / 2 + 30, { steps: 3 })
  await page.mouse.up({ button: 'middle' })
  const stageAfter = await drawing.locator('.world-stage').getAttribute('transform')
  expect(stageAfter).not.toBe(stageBefore)
  await expect(drawing.locator('pattern[patternTransform="translate(0 0)"]')).toHaveCount(1)
})

test('pans zoomed scene via GPU layer transform without rebuilding grid paths or patterns', async ({ page }) => {
  const project = createProject(20_000, 30_000)
  project.shapes = [
    {
      ...createObject({
        id: 'lawn-pat',
        kind: 'rectangle',
        origin: { x: 2000, y: 2000 },
        widthMm: 10_000,
        lengthMm: 12_000,
        angle: 0,
      }, 'surfaces'),
      style: { fill: '#b8d5a2', opacity: 0.85, pattern: 'grid', stroke: '#3d7158', strokeMm: 0.35, strokeType: 'solid' },
    },
  ]
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({
    name: 'zoom-pan.landplan.json',
    mimeType: 'application/json',
    buffer: Buffer.from(serializeProject(project)),
  })

  const drawing = page.getByLabel('Чертёж участка')
  const zoomIn = page.getByRole('button', { name: 'Увеличить масштаб' })
  for (let i = 0; i < 6; i += 1) await zoomIn.click()
  await page.waitForTimeout(200)

  const gridPath = drawing.locator('.drawing-grid path').first()
  const gridDBefore = await gridPath.getAttribute('d')
  const stageBefore = await drawing.locator('.world-stage').getAttribute('transform')
  const sceneLayer = drawing.locator('.canvas-scene-layer')

  const box = (await drawing.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.wheel(36, 24)

  await expect(sceneLayer).toHaveAttribute('style', /translate3d\(-36px, -24px, 0px?\)/u)
  expect(await gridPath.getAttribute('d')).toBe(gridDBefore)
  await expect(drawing.locator('pattern[patternTransform="translate(0 0)"]')).toHaveCount(1)

  await expect(drawing.locator('.world-stage')).not.toHaveAttribute('transform', stageBefore ?? '')
  await expect(sceneLayer).toHaveAttribute('style', /translate3d\(0px, 0px, 0px?\)/u)
})

test('shows recent projects with thumbnails on start screen and organizes topbar and options bar actions', async ({ page }) => {
  const project = createProject(20_000, 30_000)
  project.title = 'Сад у дома'
  const lawn = {
    ...createObject({ id: 'lawn-1', kind: 'rectangle', origin: { x: 1000, y: 1000 }, widthMm: 6000, lengthMm: 5000, angle: 0 }, 'surfaces'),
    name: 'Газон',
  }
  const terrace = {
    ...createObject({ id: 'terrace-1', kind: 'rectangle', origin: { x: 2000, y: 2000 }, widthMm: 4000, lengthMm: 3000, angle: 0 }, 'surfaces'),
    name: 'Терраса',
  }
  project.shapes = [lawn, terrace]

  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({
    name: 'sad.landplan.json',
    mimeType: 'application/json',
    buffer: Buffer.from(serializeProject(project)),
  })
  await expect(page.getByText('Сохранено', { exact: true })).toBeVisible()

  const exportBtn = page.getByRole('button', { name: 'Экспорт изображения', exact: true })
  await expect(exportBtn.locator('svg')).toHaveCount(1)

  const topbar = page.locator('.topbar')
  await expect(topbar.getByRole('button', { name: 'Отменить' })).toHaveCount(0)

  const optionsBar = page.getByRole('region', { name: 'Параметры инструмента' })
  await expect(optionsBar.locator('.options-main').getByRole('button', { name: 'Отменить' })).toBeVisible()
  await expect(optionsBar.locator('.options-main').getByRole('button', { name: 'Повторить' })).toBeVisible()
  await expect(optionsBar.locator('.options-right').getByRole('checkbox', { name: 'Рамка трансформации' })).toBeVisible()

  await page.getByRole('region', { name: 'Слои' }).getByRole('button', { name: 'Газон', exact: true }).click()
  await expect(optionsBar.getByRole('button', { name: 'Отразить ↔' })).toBeVisible()
  await expect(optionsBar.getByRole('button', { name: 'Пипетка стиля (I)' })).toBeVisible()
  await optionsBar.getByRole('button', { name: 'На передний план' }).click()
  await optionsBar.getByRole('button', { name: 'На задний план' }).click()

  const inspector = page.getByRole('region', { name: 'Свойства выделения' })
  await expect(inspector.getByRole('button', { name: 'Пипетка стиля (I)' })).toHaveCount(0)
  await expect(optionsBar.getByRole('button', { name: 'По левому краю' })).toHaveCount(0)

  await page.keyboard.press('ControlOrMeta+KeyA')
  await expect(optionsBar.getByRole('button', { name: 'По левому краю' })).toBeVisible()
  await expect(optionsBar.getByRole('button', { name: 'По нижнему краю' })).toBeVisible()
  await expect(optionsBar.getByRole('button', { name: 'Распределить по горизонтали' })).toHaveCount(0)
  await expect(inspector.getByRole('button', { name: 'По левому краю' })).toHaveCount(0)

  await page.keyboard.press('ControlOrMeta+KeyD')
  await page.keyboard.press('ControlOrMeta+KeyA')
  const distributeH = optionsBar.getByRole('button', { name: 'Распределить по горизонтали' })
  await expect(distributeH).toBeVisible()
  await expect(optionsBar.getByRole('button', { name: 'Распределить по вертикали' })).toBeVisible()
  await distributeH.click()

  await page.setViewportSize({ width: 640, height: 800 })
  await expect(optionsBar.getByRole('button', { name: 'По левому краю' })).toBeVisible()
  expect((await optionsBar.getByRole('button', { name: 'Распределить по вертикали' }).boundingBox())!.x).toBeLessThan(640)
  await page.setViewportSize({ width: 1280, height: 800 })

  await page.getByRole('button', { name: 'Новый проект', exact: true }).click()
  const startPanel = page.locator('.start-panel')
  await expect(startPanel.locator('hr.start-divider')).toBeVisible()
  const recentCard = startPanel.getByRole('button', { name: 'Продолжить: Сад у дома' })
  await expect(recentCard).toBeVisible()
  const thumb = recentCard.locator('img.project-thumb')
  await expect(thumb).toHaveAttribute('src', /^data:image\/svg\+xml/u)
})

test('exits note mode when selecting an object, arranges topbar icons, and supports interactive compass and zoom presets', async ({ page }) => {
  const project = createProject(20_000, 30_000)
  project.shapes = [
    {
      ...createObject({ id: 'lawn-z', kind: 'rectangle', origin: { x: 1000, y: 1000 }, widthMm: 6000, lengthMm: 5000, angle: 0 }, 'surfaces'),
      name: 'Газон',
    },
    {
      ...createObject({ id: 'house-z', kind: 'rectangle', origin: { x: 8000, y: 10000 }, widthMm: 6000, lengthMm: 5000, angle: 0 }, 'buildings'),
      family: 'house',
      name: 'Дом',
    },
  ]
  project.annotations = [
    { id: 'note-1', kind: 'text', text: 'Метка', position: { x: 5000, y: 5000 }, sizeMm: 3, angle: 0 },
  ]

  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({
    name: 'ux.landplan.json',
    mimeType: 'application/json',
    buffer: Buffer.from(serializeProject(project)),
  })

  const exportBtn = page.getByRole('button', { name: 'Экспорт изображения', exact: true })
  const printBtn = page.getByRole('button', { name: 'Печать', exact: true })
  const balanceBtn = page.getByRole('button', { name: 'Баланс территории', exact: true })
  await expect(exportBtn).toHaveText('')
  expect((await balanceBtn.boundingBox())!.x).toBeGreaterThan((await printBtn.boundingBox())!.x)

  const layers = page.getByRole('region', { name: 'Слои' })
  await layers.getByRole('button', { name: 'Метка', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Параметры подписи' })).toBeVisible()
  await layers.getByRole('button', { name: 'Газон', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Параметры подписи' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Свойства объекта' })).toBeVisible()

  await page.getByRole('button', { name: 'Настройка направления севера' }).click()
  const compassDialog = page.getByRole('dialog', { name: 'Направление севера' })
  await compassDialog.getByRole('button', { name: 'В 90°' }).click()
  await expect(page.getByRole('button', { name: 'Настройка направления севера' })).toContainText('В 90°')
  const northX = await page.locator('.canvas-compass .compass-north-text').getAttribute('x')
  expect(Number(northX)).toBeGreaterThan(30)

  await page.getByRole('button', { name: 'Настройка направления севера' }).click()
  await compassDialog.getByRole('button', { name: 'Утро (9:00)' }).click()
  await expect(page.locator('.insolation-shadow')).toHaveCount(1)
  await expect(page.locator('.insolation-ray')).toHaveCount(3)

  await compassDialog.getByRole('button', { name: 'Дуга солнца' }).click()
  await expect(page.locator('.insolation-arc')).toHaveCount(1)

  await compassDialog.getByRole('button', { name: 'Выкл' }).click()
  await expect(page.locator('.insolation-layer')).toHaveCount(0)

  const zoomBtn = page.getByLabel('Масштаб просмотра')
  await zoomBtn.click()
  const zoomDialog = page.getByRole('dialog', { name: 'Выбор масштаба' })
  await zoomDialog.getByRole('button', { name: '200 %', exact: true }).click()
  await expect(zoomBtn).toHaveText('200 %')

  await zoomBtn.click()
  await zoomDialog.getByLabel('Масштаб в процентах').fill('175')
  await zoomDialog.getByRole('button', { name: 'OK', exact: true }).click()
  await expect(zoomBtn).toHaveText('175 %')

  await zoomBtn.click()
  const fitSelectionBtn = zoomDialog.getByRole('button', { name: /По выделению/ })
  await expect(fitSelectionBtn).toBeEnabled()
  await fitSelectionBtn.click()
  await expect(zoomBtn).not.toHaveText('175 %')

  await page.keyboard.press('Escape')
  await zoomBtn.click()
  await expect(zoomDialog.getByRole('button', { name: /По выделению/ })).toBeDisabled()
  await page.keyboard.press('Escape')

  await layers.getByRole('button', { name: 'Газон', exact: true }).click()
  await zoomBtn.click()
  await zoomDialog.getByRole('button', { name: '100 %', exact: true }).click()
  await expect(zoomBtn).toHaveText('100 %')
  await page.keyboard.press('Shift+Digit2')
  await expect(zoomBtn).not.toHaveText('100 %')
})

test('checks regulatory setbacks, highlights violations and focuses object on click', async ({ page }) => {
  const project = createProject(20_000, 30_000)
  project.shapes = [
    {
      ...createObject({ id: 'house-sb', kind: 'rectangle', origin: { x: 1000, y: 10_000 }, widthMm: 6000, lengthMm: 5000, angle: 0 }, 'buildings'),
      family: 'house',
      name: 'Жилой дом',
    },
    {
      ...createObject({ id: 'shed-sb', kind: 'rectangle', origin: { x: 8000, y: 2000 }, widthMm: 3000, lengthMm: 2000, angle: 0 }, 'buildings'),
      family: 'shed',
      name: 'Хозблок',
    },
  ]

  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({
    name: 'setbacks.landplan.json',
    mimeType: 'application/json',
    buffer: Buffer.from(serializeProject(project)),
  })

  const optionsBar = page.getByRole('region', { name: 'Параметры инструмента' })
  await optionsBar.getByRole('checkbox', { name: 'Отступы' }).check()

  await expect(page.locator('.setback-zone-shape')).toHaveCount(3)
  await expect(page.locator('.setback-violation-ring')).toHaveCount(1)
  await expect(optionsBar.locator('.setback-badge')).toHaveText('1')

  const violationBtn = page.locator('.setback-violation-item', { hasText: 'Жилой дом' })
  await expect(violationBtn).toContainText('1 м < 3 м')
  await violationBtn.click()

  await expect(page.getByRole('heading', { name: 'Свойства объекта' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Свойства выделения' }).getByLabel('Название')).toHaveValue('Жилой дом')
})

test('stacks label checkboxes vertically and supports dragging and rotating labels directly on canvas', async ({ page }) => {
  const project = createProject(20_000, 30_000)
  project.shapes = [
    {
      ...createObject({ id: 'house-lbl', kind: 'rectangle', origin: { x: 4000, y: 8000 }, widthMm: 6000, lengthMm: 5000, angle: 0 }, 'buildings'),
      family: 'house',
      name: 'Дом',
      showLabel: true,
    },
  ]
  project.annotations = [
    { id: 'note-lbl', kind: 'text', text: 'Дом', position: { x: 5000, y: 10_000 }, sizeMm: 4, angle: 0 },
  ]

  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({
    name: 'labels-ux.landplan.json',
    mimeType: 'application/json',
    buffer: Buffer.from(serializeProject(project)),
  })

  const drawing = page.getByLabel('Чертёж участка')
  await drawing.locator('[data-note-id="note-lbl"] text').click()
  await expect(page.getByRole('heading', { name: 'Свойства объекта' })).toBeVisible()

  const labelBox = page.getByLabel('Подпись на объекте').boundingBox()
  const areaBox = page.getByLabel('Площадь на объекте').boundingBox()
  const dimBox = page.getByLabel('Постоянные размеры сторон').boundingBox()
  const [b1, b2, b3] = await Promise.all([labelBox, areaBox, dimBox])
  expect(b2!.y).toBeGreaterThan(b1!.y + 10)
  expect(b3!.y).toBeGreaterThan(b2!.y + 10)

  const objLabelHit = drawing.locator('[data-object-label-box="true"]')
  await expect(objLabelHit).toBeVisible()
  const objBox = (await objLabelHit.boundingBox())!
  await page.mouse.move(objBox.x + objBox.width / 2, objBox.y + objBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(objBox.x + objBox.width / 2 + 40, objBox.y + objBox.height / 2 - 25, { steps: 5 })
  await page.mouse.up()

  const labelTransformX = await page.getByLabel('Смещение подписи по X, м').inputValue()
  expect(Number(labelTransformX.replace(',', '.'))).not.toBe(0)

  const objRotate = drawing.locator('[data-label-rotate="true"]')
  const rotBox = (await objRotate.boundingBox())!
  await page.mouse.move(rotBox.x + rotBox.width / 2, rotBox.y + rotBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(rotBox.x + 40, rotBox.y + 30, { steps: 5 })
  await page.mouse.up()

  const labelAngle = await drawing.locator('.shape-auto-label').getAttribute('transform')
  expect(labelAngle).toMatch(/^rotate\(/u)

  const notePanel = page.getByRole('region', { name: 'Параметры подписи' })
  await drawing.locator('[data-note-id="note-lbl"] text').click()
  await expect(notePanel).toBeVisible()
  await expect(drawing.locator('.snap-marker')).toHaveCount(0)

  const noteRotate = drawing.locator('[data-note-rotate="true"]')
  await expect(noteRotate).toBeVisible()
  await noteRotate.hover()
  const noteRotBox = (await noteRotate.boundingBox())!
  await page.mouse.move(noteRotBox.x + noteRotBox.width / 2, noteRotBox.y + noteRotBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(noteRotBox.x + 35, noteRotBox.y + 25, { steps: 5 })
  await page.mouse.up()

  const notePanelAngle = await notePanel.getByLabel('Угол, °').inputValue()
  expect(Number(notePanelAngle.replace(',', '.'))).not.toBe(0)
  await expect(drawing.locator('.snap-marker')).toHaveCount(0)

  await notePanel.getByLabel('Высота, мм').fill('6')
  await notePanel.getByLabel('Шрифт').selectOption('serif')
  await notePanel.getByLabel('Жирный').click()
  const noteText = drawing.locator('[data-note-id="note-lbl"] text')
  await expect(noteText).toHaveCSS('font-weight', '700')
  await expect(noteText).toHaveCSS('font-family', /Georgia/u)
  await expect(notePanel.getByRole('button', { name: 'Применить подпись' })).toHaveCount(0)
  await expect(notePanel.getByRole('button', { name: 'Добавить точку' })).toHaveCount(0)

  const plotBox = (await drawing.locator('.plot-shape rect').boundingBox())!
  await page.mouse.click(plotBox.x + plotBox.width - 20, plotBox.y + plotBox.height - 20)
  await expect(notePanel).toHaveCount(0)

  await page.getByRole('button', { name: 'Подпись', exact: true }).click()
  await page.mouse.click(plotBox.x + 80, plotBox.y + 80)
  await expect(drawing.locator('.annotation-mark')).toHaveCount(2)
  await expect(notePanel).toBeVisible()
})

test('toggles grid snapping with Shift while moving notes', async ({ page }) => {
  const project = createProject(20_000, 30_000)
  project.annotations = [
    { id: 'note-shift', kind: 'text', text: 'Метка', position: { x: 5000, y: 10_000 }, sizeMm: 4, angle: 0 },
  ]

  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({
    name: 'shift-snap.landplan.json',
    mimeType: 'application/json',
    buffer: Buffer.from(serializeProject(project)),
  })

  const optionsBar = page.getByRole('region', { name: 'Параметры инструмента' })
  await optionsBar.getByLabel('Шаг').selectOption('1000')
  const snapCheckbox = optionsBar.getByRole('checkbox', { name: 'Привязка' })
  await expect(snapCheckbox).toBeChecked()

  const drawing = page.getByLabel('Чертёж участка')
  const noteEl = drawing.locator('[data-note-id="note-shift"] text')
  await noteEl.click()
  const notePanel = page.getByRole('region', { name: 'Параметры подписи' })
  await expect(notePanel).toBeVisible()

  const box1 = (await noteEl.boundingBox())!
  await page.keyboard.down('Shift')
  await page.mouse.move(box1.x + box1.width / 2, box1.y + box1.height / 2)
  await page.mouse.down()
  await page.mouse.move(box1.x + box1.width / 2 + 19, box1.y + box1.height / 2 - 13, { steps: 5 })
  await page.mouse.up()
  await page.keyboard.up('Shift')

  const xWithShiftOn = Number((await notePanel.getByLabel('X, м').inputValue()).replace(',', '.'))
  expect(Number.isInteger(xWithShiftOn)).toBe(false)

  await snapCheckbox.uncheck()
  await notePanel.getByLabel('X, м').fill('5')
  await notePanel.getByLabel('Y, м').fill('10')
  const box2 = (await noteEl.boundingBox())!
  await page.keyboard.down('Shift')
  await page.mouse.move(box2.x + box2.width / 2, box2.y + box2.height / 2)
  await page.mouse.down()
  await page.mouse.move(box2.x + box2.width / 2 + 43, box2.y + box2.height / 2 - 27, { steps: 5 })
  await page.mouse.up()
  await page.keyboard.up('Shift')

  const xWithShiftOff = Number((await notePanel.getByLabel('X, м').inputValue()).replace(',', '.'))
  const yWithShiftOff = Number((await notePanel.getByLabel('Y, м').inputValue()).replace(',', '.'))
  expect(xWithShiftOff).not.toBe(5)
  expect(Math.abs(xWithShiftOff - Math.round(xWithShiftOff))).toBeLessThan(0.01)
  expect(Math.abs(yWithShiftOff - Math.round(yWithShiftOff))).toBeLessThan(0.01)

  await notePanel.getByRole('checkbox', { name: 'Выноска' }).check()
  const leaderHandle = drawing.locator('[data-note-id="note-shift"] .annotation-leader-handle')
  await expect(leaderHandle).toBeVisible()
  await leaderHandle.hover()
  const leaderBox = (await leaderHandle.boundingBox())!
  await page.keyboard.down('Shift')
  await page.mouse.move(leaderBox.x + leaderBox.width / 2, leaderBox.y + leaderBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(leaderBox.x + 60, leaderBox.y - 25, { steps: 5 })
  await page.mouse.up()
  await page.keyboard.up('Shift')

  const leaderLine = drawing.locator('[data-note-id="note-shift"] line')
  const x1 = Number(await leaderLine.getAttribute('x1'))
  const y1 = Number(await leaderLine.getAttribute('y1'))
  const x2 = Number(await leaderLine.getAttribute('x2'))
  const y2 = Number(await leaderLine.getAttribute('y2'))
  const leaderAngle = Math.atan2(y2 - y1, x2 - x1)
  expect(Math.abs(Math.sin(4 * leaderAngle))).toBeLessThan(0.05)
})
