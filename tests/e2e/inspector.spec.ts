import { expect, test } from '@playwright/test'
import { createProject } from '../../src/domain/project'
import { createObject } from '../../src/domain/scene'
import { serializeProject } from '../../src/storage/format'

test('organizes object properties consistently and opens territory balance independently of selection', async ({ page }) => {
  const project = createProject(20000, 30000)
  project.shapes = [{ ...createObject({ id: 'house', kind: 'rectangle', origin: { x: 2000, y: 2000 }, widthMm: 6000, lengthMm: 8000, angle: 0 }, 'buildings'), name: 'Дом для проверки' }]
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({ name: 'inspector.json', mimeType: 'application/json', buffer: Buffer.from(serializeProject(project)) })
  await page.getByRole('button', { name: 'Дом для проверки', exact: true }).click()
  const inspector = page.getByRole('region', { name: 'Свойства выделения' })
  const actions = inspector.getByRole('group', { name: 'Действия с выделением' })
  await expect(actions.getByRole('button', { name: 'Править контур объекта' })).toBeVisible()
  expect((await actions.boundingBox())!.y).toBeLessThan((await inspector.getByText('Основное', { exact: true }).boundingBox())!.y)
  const labels = inspector.locator('details').filter({ has: page.locator('summary', { hasText: /^Размеры и подписи$/ }) })
  await expect(labels.locator(':scope > summary')).toBeVisible()
  const typography = await inspector.locator('summary').evaluateAll(elements => elements.filter(e => ['Основное', 'Оформление', 'Размеры и подписи'].includes(e.textContent?.trim() ?? '')).map(e => {
    const style = getComputedStyle(e)
    return [style.fontFamily, style.fontSize, style.fontWeight].join('|')
  }))
  expect(new Set(typography).size).toBe(1)
  await expect(inspector.getByText('Баланс территории', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Баланс территории', exact: true }).click()
  const balance = page.getByRole('dialog', { name: 'Баланс территории' })
  await expect(balance).toBeVisible()
  await expect(balance).toContainText('Дом для проверки')
  await page.keyboard.press('Delete')
  await balance.getByRole('button', { name: 'Закрыть' }).click()
  await expect(page.locator('[data-shape-id="house"]')).toHaveCount(1)
  await expect(page.getByRole('textbox', { name: 'Название', exact: true })).toHaveValue('Дом для проверки')
  await page.getByRole('button', { name: 'Баланс территории', exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(balance).toHaveCount(0)
})
