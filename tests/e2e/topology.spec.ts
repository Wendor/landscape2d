import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { createProject } from '../../src/domain/project'
import { createObject } from '../../src/domain/scene'
import type { SceneObject } from '../../src/domain/scene'
import { serializeProject } from '../../src/storage/format'

async function open(page: Page, shapes: SceneObject[]) {
  await page.goto('/')
  const project = { ...createProject(20_000, 30_000), shapes }
  await page.locator('input[type=file]').setInputFiles({
    name: 'topology.landplan.json', mimeType: 'application/json', buffer: Buffer.from(serializeProject(project)),
  })
  await page.getByText('Слои', { exact: true }).click()
}

test('splits a circle, previews exact arcs and restores them after reload', async ({ page }) => {
  await open(page, [createObject({
    id: 'basin', kind: 'circle', center: { x: 10_000, y: 15_000 }, radiusMm: 2000,
  })])
  await page.getByRole('button', { name: 'Круг', exact: true }).click()
  await page.getByRole('button', { name: 'Править контур объекта' }).click()
  await page.getByRole('button', { name: 'Разделить' }).click()
  for (const x of ['7', '13']) {
    await page.getByLabel('Координата X').fill(x)
    await page.getByLabel('Координата Y').fill('15')
    await page.getByRole('button', { name: 'Добавить точку' }).click()
  }
  await expect(page.locator('.topology-preview path')).toHaveCount(2)
  await page.getByRole('button', { name: 'Применить разрез' }).click()
  await expect(page.getByText('Площадь объекта 6,283 м²')).toBeVisible()
  await expect(page.getByText('Сохранено', { exact: true })).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Продолжить: План участка' }).click()
  await expect(page.getByLabel('Чертёж участка').locator('[data-shape-id] path')).toHaveCount(2)
})

test('removes a partial common boundary from two selected objects', async ({ page }) => {
  await open(page, [0, 1].map((index) => ({
    ...createObject({
      kind: 'rectangle', id: `part-${index}`, origin: { x: 3000 + 2000 * index, y: 3000 + 500 * index },
      widthMm: 2000, lengthMm: 2000, angle: 0,
    }),
    name: `Зона ${index + 1}`,
  })))
  await page.getByRole('button', { name: 'Зона 1', exact: true }).click()
  await page.getByRole('button', { name: 'Зона 2', exact: true }).click({ modifiers: ['Shift'] })
  await page.getByRole('button', { name: 'Править контур объекта' }).click()
  await page.getByRole('button', { name: 'Найти общую границу' }).click()
  await page.getByRole('button', { name: 'Общая граница 1' }).click()
  await page.getByRole('button', { name: 'Убрать общую границу' }).click()
  await expect(page.getByText('Площадь объекта 8 м²')).toBeVisible()
  await expect(page.getByLabel('Чертёж участка').locator('[data-shape-id]')).toHaveCount(1)
})
