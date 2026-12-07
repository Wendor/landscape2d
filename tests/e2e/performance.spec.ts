import { env } from 'node:process'
import { expect, test } from '@playwright/test'
import { catalog, placeSample } from '../../src/catalog/catalog'
import { createProject } from '../../src/domain/project'
import { createObject } from '../../src/domain/scene'
import { serializeProject } from '../../src/storage/format'

test('inspects and pans a 500-plant, 50-contour plan', async ({ page, browserName, browser }) => {
  test.skip(!env.PLAYWRIGHT_PERFORMANCE || browserName !== 'chromium', 'Run on the performance reference browser.')
  const base = createProject(100_000, 75_000)
  const tree = catalog.find(({ family }) => family === 'tree')!
  const plants = Array.from({ length: 500 }, (_, index) => placeSample(tree, {
    x: (index % 25) * 3700 + 3000, y: Math.floor(index / 25) * 3500 + 3200,
  }))
  const contours = Array.from({ length: 50 }, (_, index) => createObject({
    id: `contour-${index}`, kind: 'polygon',
    vertices: Array.from({ length: 20 }, (_, corner) => {
      const angle = 2 * Math.PI * corner / 20
      return { id: `corner-${index}-${corner}`,
        x: (index % 10) * 8200 + 10200 + 3200 * Math.cos(angle),
        y: Math.floor(index / 10) * 12500 + 9250 + 2600 * Math.sin(angle) }
    }),
  }))
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({
    name: 'performance.landplan.json', mimeType: 'application/json',
    buffer: Buffer.from(serializeProject({ ...base, shapes: [...contours, ...plants] })),
  })

  const drawing = page.getByLabel('Чертёж участка')
  const target = drawing.locator(`[data-shape-id="${plants[125].id}"] > circle`)
  await expect(target).toBeVisible()
  await target.evaluate((mark) => {
    mark.parentElement!.addEventListener('pointerdown', () => performance.mark('selection-start'), { once: true })
  })
  await target.click()
  await expect(page.getByRole('heading', { name: 'Свойства объекта' })).toBeVisible()
  const selectionMs = await page.evaluate(() => performance.now() - performance.getEntriesByName('selection-start')[0].startTime)

  await page.getByRole('button', { name: 'Перемещать вид' }).click()
  const viewport = (await drawing.boundingBox())!
  const x = viewport.x + viewport.width * .55
  const y = viewport.y + viewport.height * .45
  await page.mouse.move(x, y)
  await page.mouse.down()
  const fps = await drawing.evaluate(async (element, { x, y }) => {
    const start = performance.now()
    let frames = 0
    return new Promise<number>((resolve) => {
      function next(now: number) {
        const elapsed = now - start
        if (elapsed >= 1100) {
          resolve(frames / (elapsed / 1000))
          return
        }
        frames += 1
        element.dispatchEvent(new PointerEvent('pointermove', {
          pointerId: 1, pointerType: 'mouse', buttons: 1, clientX: x + elapsed / 7, clientY: y + elapsed / 11,
        }))
        requestAnimationFrame(next)
      }
      requestAnimationFrame(next)
    })
  }, { x, y })
  await page.mouse.up()
  process.stdout.write(`Browser ${browser.version()}, viewport ${page.viewportSize()?.width} × ${page.viewportSize()?.height}, inspector ${selectionMs.toFixed(1)} ms, pan ${fps.toFixed(1)} fps\n`)
  expect(selectionMs).toBeLessThan(100)
  expect(fps).toBeGreaterThanOrEqual(30)
})
