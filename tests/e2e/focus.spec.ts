import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Создать участок', exact: true }).click()
})

test('editor shortcuts do not outline pointer-focused controls', async ({ page }) => {
  const select = page.getByRole('button', { name: 'Выбрать', exact: true })
  const drawing = page.getByLabel('Чертёж участка')
  const transform = page.getByRole('checkbox', { name: 'Рамка трансформации' })
  const visibility = page.getByRole('checkbox', { name: 'Видимость слоя «Участок»' })
  const visibilityIcon = page.locator('.layer-icon-toggle').filter({ has: visibility })

  await select.click()
  await page.keyboard.press('v')
  await expect(select).toHaveAttribute('aria-pressed', 'true')
  await expect.soft(select).toHaveCSS('outline-style', 'none')

  await drawing.click({ position: { x: 10, y: 10 } })
  await page.keyboard.press('Shift')
  await expect.soft(drawing).toHaveCSS('outline-style', 'none')

  await transform.click()
  await page.keyboard.press('Shift')
  await expect.soft(transform).toHaveCSS('outline-style', 'none')

  await visibility.click()
  await page.keyboard.press('Shift')
  await expect(visibilityIcon).toHaveCSS('outline-style', 'none')

  await page.keyboard.press('Tab')
  await page.keyboard.press('Shift+Tab')
  await expect(visibility).toBeFocused()
  await expect(visibilityIcon).toHaveCSS('outline-style', 'solid')
})

test('Tab restores a visible focus indicator after pointer use', async ({ page }) => {
  const select = page.getByRole('button', { name: 'Выбрать', exact: true })
  await select.click()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Shift+Tab')
  await expect(select).toBeFocused()
  await expect(select).toHaveCSS('outline-style', 'solid')
})

test('clicking the canvas does not focus it, while Tab can', async ({ page }) => {
  const drawing = page.getByLabel('Чертёж участка')
  await drawing.click({ position: { x: 10, y: 10 } })
  await expect(drawing).not.toBeFocused()

  const previous = page.getByRole('button', { name: 'Перемещать вид' })
  await previous.focus()
  await page.keyboard.press('Tab')
  await expect(drawing).toBeFocused()
  await expect(drawing).toHaveCSS('outline-style', 'solid')
})
