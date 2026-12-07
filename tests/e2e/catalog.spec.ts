import { expect, test } from '@playwright/test'

test('places catalog objects by click and drag and restores custom samples', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Создать участок' }).click()
  const drawing = page.getByLabel('Чертёж участка')
  const palette = page.getByRole('region', { name: 'Палитра объектов' })
  await page.getByRole('button', { name: 'Добавить объект' }).click()
  await palette.getByRole('button', { name: 'Дом', exact: true })
    .dragTo(drawing, { targetPosition: { x: 400, y: 210 } })
  await expect(page.getByRole('textbox', { name: 'Название' })).toHaveValue('Дом')
  await expect(page.getByLabel('Ширина, м')).toHaveValue('6')
  await expect(page.getByLabel('Длина, м')).toHaveValue('8')

  await page.getByRole('button', { name: 'Добавить объект' }).click()
  await palette.getByRole('button', { name: 'Дерево', exact: true }).click()
  await drawing.click({ position: { x: 380, y: 310 } })
  await page.getByRole('button', { name: 'Разместить ещё' }).click()
  await drawing.click({ position: { x: 455, y: 350 } })
  await page.getByLabel('Диаметр кроны, м').fill('4')
  await page.getByRole('button', { name: 'Применить габариты' }).click()
  const radii = await drawing.locator('[data-shape-id] > circle.shape-mark').evaluateAll((marks) =>
    marks.map((mark) => Number(mark.getAttribute('r'))),
  )
  expect(radii).toHaveLength(2)
  expect(radii[1] / radii[0]).toBeCloseTo(4 / 3)
  await page.getByText('Сохранить как образец', { exact: true }).click()
  await page.getByLabel('Имя образца').fill('Яблоня')
  await page.getByRole('button', { name: 'Сохранить образец' }).click()

  await expect(page.getByText('Сохранено', { exact: true })).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Продолжить: План участка' }).click()
  await page.getByRole('button', { name: 'Добавить объект' }).click()
  await expect(palette.getByRole('button', { name: 'Яблоня', exact: true })).toBeVisible()
})
