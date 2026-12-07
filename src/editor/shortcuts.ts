export const isMac = typeof navigator !== 'undefined' && /mac/iu.test(navigator.platform || navigator.userAgent)

export function formatShortcut(combo: string): string {
  if (!isMac) return combo
  return combo
    .replace(/Ctrl\+/gu, '⌘')
    .replace(/Shift\+/gu, '⇧')
    .replace(/Alt\+/gu, '⌥')
    .replace(/Delete/gu, '⌫')
}

export interface ShortcutItem {
  keys: string
  description: string
}

export interface ShortcutGroup {
  title: string
  items: readonly ShortcutItem[]
}

export const shortcutGroups: readonly ShortcutGroup[] = [
  {
    title: 'Документ и правка',
    items: [
      { keys: 'Ctrl+Z', description: 'Отменить действие' },
      { keys: 'Ctrl+Shift+Z', description: 'Повторить действие' },
      { keys: 'Ctrl+X', description: 'Вырезать выделенное' },
      { keys: 'Ctrl+C', description: 'Копировать выделенное' },
      { keys: 'Ctrl+V', description: 'Вставить из буфера' },
      { keys: 'Ctrl+D', description: 'Дублировать выделенное' },
      { keys: 'Ctrl+G', description: 'Сгруппировать выделенные объекты' },
      { keys: 'Ctrl+Shift+G', description: 'Разгруппировать группу' },
      { keys: 'Ctrl+A', description: 'Выделить все доступные объекты' },
      { keys: 'Delete / Backspace', description: 'Удалить объекты, разметку или вершину' },
      { keys: 'Ctrl+S', description: 'Сохранить проект в файл' },
      { keys: 'Ctrl+P', description: 'Открыть предпросмотр и печать PDF' },
    ],
  },
  {
    title: 'Инструменты',
    items: [
      { keys: 'V', description: 'Выбрать и переместить' },
      { keys: 'A', description: 'Изменить контур' },
      { keys: 'U', description: 'Нарисовать фигуру' },
      { keys: 'B', description: 'Каталог объектов' },
      { keys: 'C', description: 'Нож — разрез фигуры' },
      { keys: 'J', description: 'Объединить фигуры по шву' },
      { keys: 'M', description: 'Размерная линия' },
      { keys: 'T', description: 'Подпись или выноска' },
      { keys: 'R', description: 'Рулетка — быстрый замер расстояния' },
      { keys: 'H', description: 'Рука — перемещение вида' },
      { keys: 'I', description: 'Пипетка стиля (для выбранных фигур)' },
    ],
  },
  {
    title: 'Навигация и вид',
    items: [
      { keys: 'Пробел + перетаскивание', description: 'Переместить рабочий вид' },
      { keys: 'СКМ + перетаскивание', description: 'Переместить вид средней кнопкой мыши' },
      { keys: 'Колесо / щипок', description: 'Масштабировать вокруг курсора' },
      { keys: 'Ctrl+0', description: 'Показать весь участок' },
      { keys: 'Shift+2', description: 'Приблизить к выделенному' },
      { keys: '+ / −', description: 'Увеличить или уменьшить масштаб' },
      { keys: 'Alt (удержать)', description: 'Отключить привязку / рисовать от центра' },
      { keys: 'Shift (удержать)', description: 'Переключить привязку при перемещении; углы 0°/45°/90°, квадрат/круг' },
    ],
  },
  {
    title: 'Объекты и контуры',
    items: [
      { keys: 'Стрелки', description: 'Сдвинуть выделение на 0,1 м' },
      { keys: 'Shift + Стрелки', description: 'Сдвинуть выделение на 1 м' },
      { keys: '[ / ]', description: 'Переместить объект ниже или выше' },
      { keys: 'Enter', description: 'Замкнуть контур или подтвердить операцию' },
      { keys: 'Escape', description: 'Отменить жест или выйти из инструмента' },
      { keys: '?', description: 'Показать эту памятку' },
    ],
  },
]
