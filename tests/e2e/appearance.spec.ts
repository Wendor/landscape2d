import { expect, test } from '@playwright/test'
import { catalog, placeSample } from '../../src/catalog/catalog'
import { createProject } from '../../src/domain/project'
import { serializeProject } from '../../src/storage/format'

test('draws and prints a hollow walkway with independent border opacity', async ({ page }) => {
  const project = createProject(20_000, 30_000)
  const sample = catalog.find(({ family }) => family === 'path')!
  const path = placeSample(sample, { x: 7000, y: 8000 })
  project.shapes = [{ ...path, style: { ...path.style, stroke: '#123456' } }]

  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({
    name: 'walkway-style.landplan.json', mimeType: 'application/json',
    buffer: Buffer.from(serializeProject(project)),
  })
  const walkway = page.locator('.plot-canvas .walkway-mark')
  await page.getByRole('button', { name: 'Дорожка', exact: true }).click()
  await page.getByLabel('Без заливки', { exact: true }).check()
  const outline = walkway.locator('.walkway-border')
  await expect(outline).toHaveAttribute('mask', /^url\(#/u)
  await expect(walkway.locator('.walkway-fill')).toHaveCount(0)
  await page.getByLabel('Непрозрачность границы').fill('0.4')
  await page.getByLabel('Непрозрачность границы').blur()
  await page.getByRole('button', { name: 'Печать', exact: true }).click()
  const printedOutline = page.getByRole('dialog', { name: 'Печать плана' }).locator('path[stroke="#123456"]')
  await expect(printedOutline).toHaveCount(1)
  await expect(printedOutline).toHaveAttribute('fill', 'none')
  await expect(printedOutline).toHaveAttribute('stroke-opacity', '0.4')
  await expect(printedOutline).toHaveAttribute('mask', /^url\(#/u)
})
