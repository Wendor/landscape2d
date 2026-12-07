import { describe, expect, it } from 'vitest'
import { formatShortcut, isMac, shortcutGroups } from '../src/editor/shortcuts'

describe('shortcuts', () => {
  it('contains non-empty localized shortcut groups', () => {
    expect(shortcutGroups.length).toBeGreaterThanOrEqual(4)
    for (const group of shortcutGroups) {
      expect(group.title.length).toBeGreaterThan(0)
      expect(group.items.length).toBeGreaterThan(0)
      for (const item of group.items) {
        expect(item.keys.length).toBeGreaterThan(0)
        expect(item.description.length).toBeGreaterThan(0)
      }
    }
  })

  it('formats modifier combos according to platform', () => {
    const formatted = formatShortcut('Ctrl+Shift+Z')
    expect(formatted).toBe(isMac ? '⌘⇧Z' : 'Ctrl+Shift+Z')
    expect(formatShortcut('Ctrl+C')).toBe(isMac ? '⌘C' : 'Ctrl+C')
  })
})
