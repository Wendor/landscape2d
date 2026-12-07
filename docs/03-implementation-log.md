# Журнал реализации Плана улучшений №03

**План:** [03-improvement-plan.md](./03-improvement-plan.md)

---

## Фаза 03.1 — Приближение «По выделенному» в меню масштаба

### Выполненные изменения
- [camera.ts](file:///Users/wendor/git/ladscape-2d/src/editor/camera.ts): добавлена функция `fitSelectionCamera(bounds, viewport, plotBounds, minSpanMm = 2000, maxPlotZoomFactor = 4)`, которая вписывает границы выделения с комфортным отступом, расширяет точечные/мелкие объекты минимум до `2 × 2 м` и ограничивает приближение пределом `400 %` от масштаба всего участка.
- [PlotCanvas.vue](file:///Users/wendor/git/ladscape-2d/src/ui/PlotCanvas.vue):
  - добавлен пропс `activeNoteId?: string` и вычисляемое свойство `selectionBoundsForFit`, объединяющее границы выделенных фигур (`objectBounds`), выделенной аннотации или выбранного контура участка;
  - добавлен метод `fitSelection()` (экспонирован через `defineExpose`);
  - в поповер `.zoom-popover` добавлена группа действий «Весь участок» (`Ctrl+0` / `⌘0`) и «По выделению» (`Shift+2` / `⇧2`, неактивна при пустом выделении).
- [shortcuts.ts](file:///Users/wendor/git/ladscape-2d/src/editor/shortcuts.ts), [App.vue](file:///Users/wendor/git/ladscape-2d/src/ui/App.vue): сочетание `Shift+2` (`event.code === 'Digit2'`) зарегистрировано в памятке горячих клавиш и глобальном обработчике клавиатуры.
- [style.css](file:///Users/wendor/git/ladscape-2d/src/ui/style.css): добавлены стили `.zoom-actions`, `.zoom-action-btn` и `.zoom-shortcut`.
- Тесты: добавлены модульные тесты `fitSelectionCamera` в [camera.test.ts](file:///Users/wendor/git/ladscape-2d/tests/camera.test.ts) и E2E-проверка кнопки «По выделению» и `Shift+2` в [studio.spec.ts](file:///Users/wendor/git/ladscape-2d/tests/e2e/studio.spec.ts).

### Проверки фазы 03.1
- `npm run lint`: пройдено.
- `npm run typecheck`: пройдено.
- `npm run test`: 16 файлов, 85 тестов — все пройдены.
- `npm run build`: пройдено.
- `PLAYWRIGHT_CHROME_CHANNEL=1 npm run test:e2e -- --workers=3`: 55 пройдено, 1 пропущен (существующий skip в `performance.spec.ts`).
- `git diff --check`: пройдено без замечаний.

---

## Фаза 03.2 — Подсветка инсоляции (солнце и тени) по углу севера

### Выполненные изменения
- [insolation.ts](file:///Users/wendor/git/ladscape-2d/src/domain/insolation.ts): реализован расчёт азимутов солнца и направлений падающих теней относительно `printSettings.northAngle`, высоты теней для построек и растений (`objectShadowHeightMm`), построение выпуклой оболочки тени (`computeShadowPolygon`), лучей солнца (`computeSunRays`) и обзорной дуги движения солнца (`computeSunArc`) для режимов `off`, `morning`, `noon`, `evening`, `arc`.
- [PlotCanvas.vue](file:///Users/wendor/git/ladscape-2d/src/ui/PlotCanvas.vue), [App.vue](file:///Users/wendor/git/ladscape-2d/src/ui/App.vue): добавлен слой `.insolation-layer` внутри `.world-stage` (`pointer-events="none"`), использующий `stageCamera` для сохранения стабильности при GPU-панорамировании, а также переключатель режимов инсоляции в поповере компаса севера и индикатор на кнопке угла.
- [style.css](file:///Users/wendor/git/ladscape-2d/src/ui/style.css): добавлены стили теней, солнечных лучей, дуги и секции инсоляции в поповере для светлой и тёмной тем.
- Тесты: создан [insolation.test.ts](file:///Users/wendor/git/ladscape-2d/tests/insolation.test.ts) и расширен [studio.spec.ts](file:///Users/wendor/git/ladscape-2d/tests/e2e/studio.spec.ts).

### Проверки фазы 03.2
- `npm run lint`: пройдено.
- `npm run typecheck`: пройдено.
- `npm run test`: 17 файлов, 88 тестов — все пройдены.
- `npm run build`: пройдено.
- `PLAYWRIGHT_CHROME_CHANNEL=1 npm run test:e2e -- --workers=3`: 55 пройдено, 1 пропущен (существующий skip в `performance.spec.ts`).
- `git diff --check`: пройдено без замечаний.

---

## Фаза 03.3 — Выравнивание и распределение в верхней панели параметров

### Выполненные изменения
- [App.vue](file:///Users/wendor/git/ladscape-2d/src/ui/App.vue): в контекстную панель `.options-bar` (рядом с кнопками отражения) перенесены 6 иконочных кнопок выравнивания (при `selected.length >= 2`) и 2 иконочные кнопки распределения (при `selected.length >= 3`) с векторными SVG-иконками, `aria-label` и `title`.
- [ObjectInspector.vue](file:///Users/wendor/git/ladscape-2d/src/ui/ObjectInspector.vue): удалён дублирующийся блок кнопок выравнивания и распределения, а также неиспользуемые события `align` / `distribute`.
- [style.css](file:///Users/wendor/git/ladscape-2d/src/ui/style.css): добавлен переносимый контейнер `.options-align-group` вместо `.align-grid`.
- Тесты: расширен [studio.spec.ts](file:///Users/wendor/git/ladscape-2d/tests/e2e/studio.spec.ts) проверками появления кнопок выравнивания (2+ объекта) и распределения (3+ объекта) в `.options-bar`, отсутствия дубля в инспекторе и вёрстки на узком экране (640 px).

### Проверки фазы 03.3
- `npm run lint`: пройдено.
- `npm run typecheck`: пройдено.
- `npm run test`: 17 файлов, 88 тестов — все пройдены.
- `npm run build`: пройдено.
- `PLAYWRIGHT_CHROME_CHANNEL=1 npm run test:e2e -- --workers=3`: 55 пройдено, 1 пропущен (существующий skip в `performance.spec.ts`).
- `git diff --check`: пройдено без замечаний.

---

## Фаза 03.4 — Контроль нормативных отступов от границ участка

### Выполненные изменения
- [project.ts](file:///Users/wendor/git/ladscape-2d/src/domain/project.ts), [format.ts](file:///Users/wendor/git/ladscape-2d/src/storage/format.ts): добавлен интерфейс `SetbackSettings`, значения по умолчанию `defaultSetbackSettings` (СП 53.13330: жилой дом `3 м`, хозпостройки `1 м`, высокие деревья `4 м`, кустарники `1 м`), опциональное поле `setbacks` в `ProjectDocument` и валидация `readSetbacks`.
- [setbacks.ts](file:///Users/wendor/git/ladscape-2d/src/geometry/setbacks.ts): реализованы классификация объектов (`setbackCategory`), расчёт минимального расстояния от контура/кроны до границы участка (`distanceToPlotBoundaryMm`), построение внутренних охранных зон через `offsetPlot` (`buildSetbackZones`) и проверка нарушений (`evaluateSetbacks`).
- [PlotCanvas.vue](file:///Users/wendor/git/ladscape-2d/src/ui/PlotCanvas.vue), [App.vue](file:///Users/wendor/git/ladscape-2d/src/ui/App.vue), [style.css](file:///Users/wendor/git/ladscape-2d/src/ui/style.css): добавлены пунктирные контуры охранных зон и подсветка нарушающих объектов внутри `.world-stage`, переключатель «Отступы» с бейджем числа нарушений в `.options-bar`, секция настроек норм и кликабельный список замечаний в инспекторе участка.
- Тесты: создан [setbacks.test.ts](file:///Users/wendor/git/ladscape-2d/tests/setbacks.test.ts), расширены [storage.test.ts](file:///Users/wendor/git/ladscape-2d/tests/storage.test.ts) и [studio.spec.ts](file:///Users/wendor/git/ladscape-2d/tests/e2e/studio.spec.ts).

### Проверки фазы 03.4
- `npm run lint`: пройдено.
- `npm run typecheck`: пройдено.
- `npm run test`: 18 файлов, 90 тестов — все пройдены.
- `npm run build`: пройдено.
- `PLAYWRIGHT_CHROME_CHANNEL=1 npm run test:e2e -- --workers=3`: 56 пройдено, 1 пропущен (существующий skip в `performance.spec.ts`).
- `git diff --check`: пройдено без замечаний.

---

## Фаза 03.5 — Сжатый формат файла (`.landplan`) и открытие перетаскиванием (Drag-and-Drop)

### Выполненные изменения
- [archive.ts](file:///Users/wendor/git/ladscape-2d/src/storage/archive.ts):
  - без сторонних зависимостей реализованы табличный `crc32`, упаковщик `packProjectArchive` и распаковщик `unpackProjectArchive`;
  - при сохранении формируется стандартный ZIP-контейнер `.landplan` с `project.json` (сжатие `deflate-raw` через `CompressionStream` с fallback на `stored`) и отдельной бинарной записью `backdrop.<ext>` (без base64-раздувания при наличии подложки);
  - при чтении формат определяется по magic bytes (`PK\x03\x04` для ZIP, `0x1f 0x8b` для GZIP и UTF-8 JSON для `.landplan.json`), проверяются CRC32, безопасность путей и лимиты размера (`50 МБ` на запись, `60 МБ` суммарно).
- [App.vue](file:///Users/wendor/git/ladscape-2d/src/ui/App.vue), [ExportDialog.vue](file:///Users/wendor/git/ladscape-2d/src/ui/ExportDialog.vue), [style.css](file:///Users/wendor/git/ladscape-2d/src/ui/style.css):
  - сохранение проекта переведено на `.landplan`, добавлена кнопка «Скачать JSON (.landplan.json)» в диалоге экспорта;
  - расширен `accept` у выбора файла (`.landplan,.landplan.json,.json,.gz`), обновлены подсказки кнопок;
  - реализован глобальный Drag-and-Drop файлов на окно с оверлеем-подсказкой (игнорирует внутреннее перетаскивание образцов каталога `application/x-landplan-sample`) и сохранением текущего проекта при ошибке чтения.
- Тесты: расширены [storage.test.ts](file:///Users/wendor/git/ladscape-2d/tests/storage.test.ts), [storage.spec.ts](file:///Users/wendor/git/ladscape-2d/tests/e2e/storage.spec.ts) (включая E2E-сценарий Drag-and-Drop) и [studio.spec.ts](file:///Users/wendor/git/ladscape-2d/tests/e2e/studio.spec.ts).

### Проверки фазы 03.5 (итоговые)
- `npm run lint`: пройдено.
- `npm run typecheck`: пройдено.
- `npm run test`: 18 файлов, 93 теста — все пройдены.
- `npm run build`: пройдено.
- `PLAYWRIGHT_CHROME_CHANNEL=1 npm run test:e2e -- --workers=3`: 57 пройдено, 1 пропущен (существующий skip в `performance.spec.ts`).
- `git diff --check`: пройдено без замечаний.

---

## Итог по Плану №03

Все 5 фаз (`03.1`–`03.5`) реализованы полностью, без комментариев в исходном коде, с полной русской локализацией интерфейса и верификацией полным набором линтера, проверки типов, сборки, 93 модульных тестов и 57 активных E2E-сценариев Playwright.
