import { expect, test } from '@playwright/test'
import { join } from 'node:path'

const examples = [
  ['01-basseyn-i-banya', 'Бассейн, баня и зона барбекю', 100, '1:200'],
  ['02-patio-i-sport', 'Патио, бассейн и спортивная площадка', 44, '1:200'],
  ['03-scheben-i-kacheli', 'Щебёночная зона и садовые качели', 33, '1:100'],
  ['04-uchastok-u-lesa', 'Участок у леса с плодовым садом', 70, '1:200'],
] as const

for (const [file, projectTitle, objectCount, scale] of examples) {
  test(`reopens and reprints the traced drawing ${file}`, async ({ page }) => {
    await page.goto('/')
    await page.locator('input[type=file]').setInputFiles(join('hand-examples', 'digital', `${file}.landplan.json`))
    await expect(page.getByText(projectTitle, { exact: true })).toBeVisible()
    await expect(page.getByLabel('Чертёж участка').locator('[data-shape-id]')).toHaveCount(objectCount)
    await page.getByRole('button', { name: 'Печать', exact: true }).click()
    const preview = page.getByRole('dialog', { name: 'Печать плана' })
    await expect(preview.getByLabel('Масштаб листа')).toHaveText(scale)
    await expect(preview.getByRole('link', { name: 'Скачать PDF' })).toBeVisible()
  })
}
