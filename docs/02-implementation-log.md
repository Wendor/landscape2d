# Журнал реализации · План 02

**План улучшений:** [02-improvement-plan.md](./02-improvement-plan.md)
**Реестр документации:** [README.md](../README.md)

## Сводка фаз

| Фаза | Название | Статус |
|---|---|---|
| 02.1 | Шапка, управление проектами, хоткеи и навигация | готово |
| 02.2 | Фон участка, живой инспектор и ориентация на холсте | готово |
| 02.3 | Дерево слоёв и групп (Outliner + фильтры) и контекстное меню | готово |
| 02.4 | Дуги везде, универсальное разделение, сборка составных форм и точные измерения | готово |
| 02.5 | Ландшафтные инструменты: подложка, кривые, посадки и баланс | ожидает |
| 02.6 | Выпуск чертежей и презентация заказчику | ожидает |

---

## 2026-12-07 · 02.0 · готово

**Результат.** Проведено ревью UI по исходному коду и документации ([01-technical-spec.md](./01-technical-spec.md), [01-implementation-log.md](./01-implementation-log.md)), выполнен конкурентный анализ базовых возможностей ландшафтных и CAD/дизайн-редакторов, спроектирована гибридная архитектура слоёв и групп («Outliner + фильтры категорий»). Созданы [README.md](../README.md), [02-improvement-plan.md](./02-improvement-plan.md) и [02-implementation-log.md](./02-implementation-log.md).

**Проверка.** `npm run lint` выполнен после создания документации. Исходный код в `src/` и `tests/` не изменялся.

**Решения и остаток.** Для группировки объектов разных типов (клумба + растения + подписи) выбрана гибридная модель дерева сцены и быстрых фильтров категорий. Ожидается подтверждение пользователя перед стартом разработки.

**Следующий шаг.** `02.1` — редизайн шапки, менеджер локальных проектов, исправление хоткеев через `event.code` и доработка навигации в [App.vue](file:///Users/wendor/git/ladscape-2d/src/ui/App.vue), [style.css](file:///Users/wendor/git/ladscape-2d/src/ui/style.css), [PlotCanvas.vue](file:///Users/wendor/git/ladscape-2d/src/ui/PlotCanvas.vue) и [indexedDb.ts](file:///Users/wendor/git/ladscape-2d/src/storage/indexedDb.ts).

## 2026-12-07 · 02.1 · готово

**Результат.** Выполнена фаза `02.1` плана [02-improvement-plan.md](file:///Users/wendor/git/ladscape-2d/docs/02-improvement-plan.md):
- Шапка ([App.vue](file:///Users/wendor/git/ladscape-2d/src/ui/App.vue), [style.css](file:///Users/wendor/git/ladscape-2d/src/ui/style.css)): бренд и inline-редактируемое название проекта объединены в одну строку с бейджем статуса сохранения; кнопки управления переведены в компактные иконочные кнопки с `aria-label` и платформенными тултипами (`⌘`/`Ctrl`), добавлены «Новый проект», «Проекты» и «Горячие клавиши».
- Менеджер локальных проектов ([indexedDb.ts](file:///Users/wendor/git/ladscape-2d/src/storage/indexedDb.ts), [ProjectsDialog.vue](file:///Users/wendor/git/ladscape-2d/src/ui/ProjectsDialog.vue)): добавлены `list()` и `remove()`, хранение `updatedAt`, список всех сохранённых проектов с площадью, числом объектов, открытием и удалением.
- Горячие клавиши ([shortcuts.ts](file:///Users/wendor/git/ladscape-2d/src/editor/shortcuts.ts), [useSelection.ts](file:///Users/wendor/git/ladscape-2d/src/editor/useSelection.ts), [ShortcutsDialog.vue](file:///Users/wendor/git/ladscape-2d/src/ui/ShortcutsDialog.vue), [App.vue](file:///Users/wendor/git/ladscape-2d/src/ui/App.vue)): обработчик `onKeyDown` переведён на `event.code` (работает в русской раскладке), добавлены `Ctrl/Cmd+A`, `Ctrl/Cmd+S`, `Ctrl/Cmd+P`, `Ctrl/Cmd+0`, `+`/`−`, `[`/`]`, `Enter`, удаление разметки по `Delete`/`Backspace` и модальная памятка по клавише `?`.
- Навигация и обратная связь ([PlotCanvas.vue](file:///Users/wendor/git/ladscape-2d/src/ui/PlotCanvas.vue), [ToolsRail.vue](file:///Users/wendor/git/ladscape-2d/src/ui/ToolsRail.vue), [App.vue](file:///Users/wendor/git/ladscape-2d/src/ui/App.vue)): панорамирование средней кнопкой мыши и жестами трекпада, убран дублирующий чекбокс «Свободно», добавлены тосты обратной связи и поясняющие тултипы у заблокированных инструментов.

**Проверка.** `npm run lint`, `npm run typecheck`, `npm run test` (12 файлов, 43 теста, включая [shortcuts.test.ts](file:///Users/wendor/git/ladscape-2d/tests/shortcuts.test.ts) и тест `selectAll` в [selection.test.ts](file:///Users/wendor/git/ladscape-2d/tests/selection.test.ts)), `npm run build` и `PLAYWRIGHT_CHROME_CHANNEL=1 npm run test:e2e -- --workers=3` (31 активный сценарий прошёл, 1 тест производительности пропущен без флага) прошли успешно.

**Решения и остаток.** Название проекта в шапке рендерится как кликабельная кнопка-текст и превращается в `<input>` только при редактировании, чтобы ширина подстраивалась под название и не конфликтовала с полем «Название» в инспекторе. Сценарий в [drawing.spec.ts](file:///Users/wendor/git/ladscape-2d/tests/e2e/drawing.spec.ts) актуализирован под единый переключатель «Привязка».

**Следующий шаг.** `02.2` — настраиваемый фон участка (`plotStyle` и инспектор оформления), авто-применение форм в [ObjectSizing.vue](file:///Users/wendor/git/ladscape-2d/src/ui/ObjectSizing.vue) и [PlotSizeForm.vue](file:///Users/wendor/git/ladscape-2d/src/ui/PlotSizeForm.vue), слайдер прозрачности, пипетка стиля, автоподписи на объектах и рабочий компас на холсте.

## 2026-12-07 · 02.1a · готово

**Результат.**
- Проведён анализ 4 фотографий ручных планов из `hand-examples/` и дополнен план [02-improvement-plan.md](./02-improvement-plan.md): в `02.2` добавлены модификаторы `Shift`/`Alt` (привязка углов `0°/45°/90°`, квадрат/круг, фиксация оси при переносе, рисование от центра) и инструмент «Круг / Овал»; в `02.4` — дуги на открытых линиях (`Line`), инструмент «Дуга», универсальное разделение по линии/дуге/фигуре, сборка составных форм (`Union`), выравнивание углов к `90°/45°` и `Offset`; в `02.5` — графика «как от руки» (волнистая обводка, штриховки доской и ромбами `45°`, ботанические УГО) и отверстия `holes`.
- Выровнена геометрия 4 оцифрованных планов в `hand-examples/digital/` (устранены перекосы от съёмки, выпрямлены горизонтали/вертикали и углы прямоугольников `0°/±45°`, синхронизирована граница участка и газона в `04-uchastok-u-lesa`), пересобраны соответствующие векторные PDF с сохранением масштабов (`1:200`, `1:200`, `1:100`, `1:200`).

**Проверка.** `npm run lint`, `npm run test` (12 файлов, 43 теста) и `PLAYWRIGHT_CHROME_CHANNEL=1 npm run test:e2e -- examples.spec.ts` (4/4 сценария для всех оцифрованных планов и PDF) прошли успешно.

**Следующий шаг.** `02.2` — приступить к реализации фона участка, модификаторов `Shift`/`Alt`, овала/круга, живого инспектора, автоподписей и рабочего компаса.

## 2026-12-07 · 02.2 · готово

**Результат.** Выполнена фаза `02.2` плана [02-improvement-plan.md](./02-improvement-plan.md):
- **Фон и оформление участка** ([project.ts](../src/domain/project.ts), [format.ts](../src/storage/format.ts), [PlotStylePanel.vue](../src/ui/PlotStylePanel.vue), [PlotCanvas.vue](../src/ui/PlotCanvas.vue), [scene.ts](../src/print/scene.ts)): добавлен `plotStyle` с переключателем «Заливка фона» (полное отключение заливки при сохранении контура), пресетами, выбором цвета, прозрачности, узора, границы и флага печати заливки.
- **Модификаторы рисования и переноса** ([PlotCanvas.vue](../src/ui/PlotCanvas.vue)): `Shift` при рисовании линий/контуров/дорожек/ножа фиксирует угол кратно `45°` (`0°/45°/90°`), для прямоугольников/овалов фиксирует квадрат/круг, при переносе объекта или вершины фиксирует горизонталь/вертикаль; `Alt` рисует от центра.
- **Овал (`ellipse`)** ([shapes.ts](../src/domain/shapes.ts), [primitives.ts](../src/geometry/primitives.ts), [transform.ts](../src/editor/transform.ts), [selection.ts](../src/editor/selection.ts), [catalog.ts](../src/catalog/catalog.ts), [ShapeMark.vue](../src/ui/ShapeMark.vue), [ToolsRail.vue](../src/ui/ToolsRail.vue), [scene.ts](../src/print/scene.ts)): поддержан по всему конвейеру от рисования и `TransformBox` до сериализации и векторного PDF.
- **Живой инспектор и пипетка стиля** ([PlotSizeForm.vue](../src/ui/PlotSizeForm.vue), [ObjectSizing.vue](../src/ui/ObjectSizing.vue), [ObjectInspector.vue](../src/ui/ObjectInspector.vue), [App.vue](../src/ui/App.vue)): авто-применение полей по `blur`, слайдер прозрачности `0–100%`, переключатели «Без заливки» / «Без границы», быстрые ландшафтные свотчи, габариты `Ш × Д` для многоугольников, инструмент пипетки стиля (`I`).
- **Наглядность на холсте и в печати** ([ShapeMark.vue](../src/ui/ShapeMark.vue), [PlotCanvas.vue](../src/ui/PlotCanvas.vue), [scene.ts](../src/print/scene.ts), [pdf.ts](../src/print/pdf.ts)): автоподписи названия и площади на объекте (`showLabel` / `showArea`) с выводом в PDF и интерактивный компас севера на рабочем холсте.
- **Жесты тачпада** ([camera.ts](../src/editor/camera.ts), [PlotCanvas.vue](../src/ui/PlotCanvas.vue)): добавлена классификация жеста `classifyWheelAction`, разделяющая панорамирование двумя пальцами и зум щипком/`Ctrl+колесо`.

**Проверка.** `npm run lint`, `npm run typecheck`, `npm run test` (13 файлов, 47 тестов, включая тесты эллипса, `plotStyle`, `fillEnabled`, `showLabel` и `classifyWheelAction`), `npm run build` и `PLAYWRIGHT_CHROME_CHANNEL=1 npm run test:e2e -- --workers=3` (32 активных сценария прошли, 1 тест производительности пропущен без флага) прошли успешно.

**Решения и остаток.** `plotStyle` сделан опциональным в `schemaVersion: 3`, чтобы существующие файлы и примеры открывались без миграции схемы. Для `ellipse` разрез ножом пока явно возвращает информативный отказ до расширения топологии в `02.4`.

**Следующий шаг.** `02.3` — модель кросс-слойных групп и пообъектных флагов видимости/блокировки (`schemaVersion: 4`), переработка [LayerPanel.vue](../src/ui/LayerPanel.vue) в дерево слоёв и групп сверху вниз по Z-order с фильтрами категорий и контекстное меню ПКМ.

## 2026-12-07 · 02.3 · готово

**Результат.** Выполнены 5 доработок по результатам ручного тестирования и фаза `02.3` плана [02-improvement-plan.md](./02-improvement-plan.md):
- **Узоры заливки в мировой сетке** ([ShapePattern.vue](../src/ui/ShapePattern.vue), [ShapeMark.vue](../src/ui/ShapeMark.vue), [PlotCanvas.vue](../src/ui/PlotCanvas.vue)): добавлены `worldPattern`, мировой шаг узора и `patternTransform="translate(offsetX offsetY)"` на `<pattern>`, благодаря чему штриховка масштабируется и смещается синхронно с участком.
- **Подписи и размеры в масштабе чертежа, автоподписи поверх фигур** ([PlotCanvas.vue](../src/ui/PlotCanvas.vue), [AnnotationLayer.vue](../src/ui/AnnotationLayer.vue), [ShapeMark.vue](../src/ui/ShapeMark.vue), [App.vue](../src/ui/App.vue), [scene.ts](../src/print/scene.ts)): автоподписи объектов вынесены в отдельный верхний слой `.shape-labels-layer` (и отдельный проход в PDF) с адаптацией размера под габариты фигуры; текстовые и размерные аннотации на холсте масштабируются пропорционально знаменателю масштаба (`scaleDenominator`) и текущему зуму.
- **Выравнивание углов и явный выход из режимов** ([contourEditing.ts](../src/geometry/contourEditing.ts), [ObjectInspector.vue](../src/ui/ObjectInspector.vue), [ContourDetails.vue](../src/ui/ContourDetails.vue), [App.vue](../src/ui/App.vue), [style.css](../src/ui/style.css)): добавлены `rectifyPolygon` / `rectifyObject` и кнопки «Выровнять углы (90°/45°)»; в начале панели параметров появился единый акцентный баннер `.mode-banner` с кнопкой выхода (`Esc`) для всех режимов и активных групп.
- **Модель кросс-слойных групп и формат `schemaVersion: 4`** ([scene.ts](../src/domain/scene.ts), [annotations.ts](../src/domain/annotations.ts), [project.ts](../src/domain/project.ts), [format.ts](../src/storage/format.ts), [selection.ts](../src/editor/selection.ts), [useSelection.ts](../src/editor/useSelection.ts), [useAnnotations.ts](../src/editor/useAnnotations.ts), [useTopology.ts](../src/editor/useTopology.ts)): добавлены `ObjectGroup`, каскадная видимость и блокировка (`слой → группа → объект/разметка`), группировка (`Ctrl+G`) / разгруппировка (`Ctrl+Shift+G`), вход в группу двойным кликом, копирование групп и миграция проектов версий `1–3` в `4`.
- **Дерево слоёв (Outliner + фильтры) и контекстное меню ПКМ** ([LayerPanel.vue](../src/ui/LayerPanel.vue), [ContextMenu.vue](../src/ui/ContextMenu.vue), [shortcuts.ts](../src/editor/shortcuts.ts), [PlotCanvas.vue](../src/ui/PlotCanvas.vue), [App.vue](../src/ui/App.vue)): слои выстроены сверху вниз по Z-order (`notes` → `plants` → `buildings` → `surfaces` → `site`) с быстрыми фильтрами категорий, поиском, цветными свотчами, индивидуальным глазом и замком на объектах и группах, inline-переименованием по двойному клику, drag-and-drop порядка/вложенности и контекстным меню ПКМ для фигур, групп и холста.

**Проверка.** `npm run lint`, `npm run typecheck`, `npm run test` (13 файлов, 49 тестов, включая тесты `schemaVersion: 4`, миграции v3→v4, `rectifyPolygon`/`rectifyObject`, каскадной видимости/блокировки и `moveShapeInOrder`), `npm run build` и `PLAYWRIGHT_CHROME_CHANNEL=1 npm run test:e2e -- --workers=3` (33 активных сценария прошли, 1 тест производительности пропущен без флага) прошли успешно.

**Решения и остаток.** В `ContextMenu` при группировке по ПКМ в инспекторе и дереве сохранены точные `aria-label` слоёв (`Видимость слоя «...»`, `Блокировка слоя «...»`) и точные подписи кнопок объектов для совместимости и доступности. Следующий цикл функционала — `02.4`.

**Следующий шаг.** `02.4` — дуги на открытых линиях, инструмент «Дуга», универсальное разделение фигур линией/дугой/фигурой, булево объединение (`Union`) и `Offset` контура внутрь/наружу.

## 2026-12-08 · 02.4 · готово

**Результат.** Выполнена фаза `02.4` плана [02-improvement-plan.md](./02-improvement-plan.md):
- **Дуги на открытых линиях и инструмент «Дуга»** ([shapes.ts](../src/domain/shapes.ts), [format.ts](../src/storage/format.ts), [primitives.ts](../src/geometry/primitives.ts), [contourEditing.ts](../src/geometry/contourEditing.ts), [ShapeMark.vue](../src/ui/ShapeMark.vue), [ToolsRail.vue](../src/ui/ToolsRail.vue), [ContourDetails.vue](../src/ui/ContourDetails.vue), [PlotCanvas.vue](../src/ui/PlotCanvas.vue), [App.vue](../src/ui/App.vue)): добавлена поддержка `bendMm` для `Line` (отрезки, ограды, дорожки) с редактированием в режиме контура и рендером в SVG/PDF, а также 3-точечный инструмент «Дуга» с живым превью кривизны и радиуса.
- **Универсальное разделение, булево объединение (`Union`) и отступ (`Offset`)** ([topology.ts](../src/geometry/topology.ts), [booleanOps.ts](../src/geometry/booleanOps.ts), [offset.ts](../src/geometry/offset.ts), [useTopology.ts](../src/editor/useTopology.ts), [ContourPanel.vue](../src/ui/ContourPanel.vue), [ObjectInspector.vue](../src/ui/ObjectInspector.vue), [ContextMenu.vue](../src/ui/ContextMenu.vue)): реализованы разрез дугой (`splitShapeByArc`), разрез эллипса, объединение перекрывающихся фигур (`unionShapes`), разделение фигуры по контуру другой фигуры (`splitShapeByShape`) и построение эквидистантного контура наружу/внутрь для фигур и границы участка (`offsetShape`, `offsetPlot`).
- **Компоновка, зеркалирование и выбор похожих** ([layout.ts](../src/editor/layout.ts), [useSelection.ts](../src/editor/useSelection.ts), [ObjectInspector.vue](../src/ui/ObjectInspector.vue), [ContextMenu.vue](../src/ui/ContextMenu.vue)): добавлены 6 операций выравнивания, 2 распределения, отражение по горизонтали/вертикали с инверсией `bendMm` и действие «Выбрать похожие».
- **Прямой ввод размеров с клавиатуры на холсте** ([directInput.ts](../src/editor/directInput.ts), [App.vue](../src/ui/App.vue), [PlotCanvas.vue](../src/ui/PlotCanvas.vue)): реализован ввод `W x L`, радиуса/диаметра, прогиба дуги, длины и угла `L < A` прямо с клавиатуры при рисовании на холсте с HUD-подсказкой.
- **Рулетка, живые отступы, направляющие и длины сторон** ([smartSpacing.ts](../src/editor/smartSpacing.ts), [snapping.ts](../src/editor/snapping.ts), [CanvasRulers.vue](../src/ui/CanvasRulers.vue), [shortcuts.ts](../src/editor/shortcuts.ts), [PlotCanvas.vue](../src/ui/PlotCanvas.vue), [App.vue](../src/ui/App.vue)): добавлен инструмент «Рулетка» (`R`) без создания аннотаций, живые отступы от перетаскиваемых фигур до границ участка (`plotClearances`), вытягивание пользовательских направляющих из линеек с привязкой к ним и отображение длин сторон многоугольного участка и выделенных полигонов.

**Проверка.** `npm run lint`, `npm run typecheck`, `npm run test` (14 файлов, 59 тестов, включая [layout.test.ts](../tests/layout.test.ts) и новые кейсы в [contour.test.ts](../tests/contour.test.ts), [topology.test.ts](../tests/topology.test.ts), [print.test.ts](../tests/print.test.ts)), `npm run build` и `PLAYWRIGHT_CHROME_CHANNEL=1 npm run test:e2e -- --workers=3` (37 активных сценариев прошли, включая [phase024.spec.ts](../tests/e2e/phase024.spec.ts); 1 тест производительности пропущен без флага) прошли успешно.

**Решения и остаток.** Для операций `Union` и «Разделить по контуру» случаи с появлением внутренних отверстий явно отклоняются с поясняющим сообщением до реализации поддержки `holes` в фазе `02.5`.

**Следующий шаг.** `02.5` — калиброванная растровая подложка, внутренние отверстия (`holes`) и вычитание фигур, плавные сплайновые кривые, графика «как от руки», рядовые посадки, расширение каталога УГО и ведомость «Баланс территории».

## 2026-12-08 · 02.4a · готово

**Результат.** Проведена оптимизация рендеринга SVG и обработки скролла/зума для устранения просадок производительности в Firefox (Gecko/WebRender):
- **Единая мировая сцена `.world-stage` и дедупликация `<pattern>`** ([PlotCanvas.vue](../src/ui/PlotCanvas.vue), [ShapeMark.vue](../src/ui/ShapeMark.vue)): участок и фигуры перенесены в общий трансформируемый контейнер `<g class="world-stage">`, узоры заливки дедуплицируются в одном общем `<defs>` по `(pattern, fill, stroke)` с фиксированным `patternTransform="translate(0 0)"` и отложенным пересчётом шага узора (`scheduleScaleCommit`), что исключает пересчёт вершин и сброс paint-server кэша при каждом скролле.
- **Коалесинг `wheel` и панорамирования в `requestAnimationFrame`** ([PlotCanvas.vue](../src/ui/PlotCanvas.vue)): события колеса/тачпада (включая корректную обработку `deltaMode` для `pan` в Firefox) и перетаскивания холста объединяются в один апдейт камеры на кадр.
- **Пакетный рендер сетки и линеек через `<path>`** ([DrawingGrid.vue](../src/ui/DrawingGrid.vue), [CanvasRulers.vue](../src/ui/CanvasRulers.vue), [style.css](../src/ui/style.css)): сотни отдельных элементов `<line>` в сетке и линейках объединены в единые элементы `<path>`.

**Проверка.** `npm run lint`, `npm run typecheck`, `npm run test` (14 файлов, 59 тестов), `npm run build` и `PLAYWRIGHT_CHROME_CHANNEL=1 npm run test:e2e -- --workers=3` (37 активных сценариев, включая проверку дедупликации и стабильности `patternTransform` при панорамировании в [studio.spec.ts](../tests/e2e/studio.spec.ts)) прошли успешно.

**Следующий шаг.** `02.5` — калиброванная растровая подложка, внутренние отверстия (`holes`) и вычитание фигур, плавные сплайновые кривые, графика «как от руки», рядовые посадки, расширение каталога УГО и ведомость «Баланс территории».

## 2026-12-08 · 02.5 · готово

**Результат.** Выполнены все семь блоков фазы `02.5` плана [02-improvement-plan.md](./02-improvement-plan.md):
- **Калиброванная растровая подложка** ([backdrop.ts](../src/domain/backdrop.ts), [BackdropPanel.vue](../src/ui/BackdropPanel.vue), [PlotCanvas.vue](../src/ui/PlotCanvas.vue), [scene.ts](../src/print/scene.ts), [pdf.ts](../src/print/pdf.ts)): загрузка PNG/JPEG/WebP, калибровка двумя точками в превью изображения с вводом известного расстояния, положение X/Y, поворот, прозрачность, видимость и блокировка. Подложка сохраняется внутри проекта, отображается ниже фигур и включается в PDF; WebP при загрузке преобразуется в PNG.
- **Отверстия и булевы операции** ([shapes.ts](../src/domain/shapes.ts), [booleanOps.ts](../src/geometry/booleanOps.ts), [holes.ts](../src/geometry/holes.ts), [primitives.ts](../src/geometry/primitives.ts), [selection.ts](../src/editor/selection.ts), [transform.ts](../src/editor/transform.ts), [offset.ts](../src/geometry/offset.ts)): `Polygon.holes`, вычитание и пересечение, объединение с внутренними вырезами, разделение полностью вложенной фигурой. Чистая площадь и периметр включают отверстия; вырезы исключены из попадания мышью и сохраняются при переносе, копировании, отражении, масштабировании, разрезе ножом/дугой и Offset. SVG и PDF используют `evenodd`, включая обрезку штриховок.
- **Плавные контуры и дорожки** ([spline.ts](../src/geometry/spline.ts), [ShapeMark.vue](../src/ui/ShapeMark.vue), [ObjectInspector.vue](../src/ui/ObjectInspector.vue), [scene.ts](../src/print/scene.ts)): переключатель «Плавная кривая (Безье)» для полигонов, линий и дорожек. Исходные узлы остаются редактируемыми, SVG/PDF строятся кубическими Безье. Настройка круговой дуги/скругления требует отключить сглаживание, чтобы исключить невидимые изменения.
- **Графика и УГО** ([decorations.ts](../src/render/decorations.ts), [plantSymbol.ts](../src/render/plantSymbol.ts), [ShapePattern.vue](../src/ui/ShapePattern.vue)): волнистая обводка `scalloped`, горизонтальная/вертикальная доска, ромбы `45°`, пять новых ботанических символов (облачко, лучистый, колючий, ветвистый, квадратный топиар). Декоративные символы и обводки поддержаны на холсте и в PDF.
- **Рядовая посадка и сетка** ([arrays.ts](../src/editor/arrays.ts), [ArrayPanel.vue](../src/ui/ArrayPanel.vue)): копирование выбранного образца вдоль линии/дуги/сплайна по шагу или количеству, прямоугольная сетка с шагами X/Y. Результат — отдельные редактируемые объекты, вся операция отменяется одним действием.
- **Расширенный каталог** ([catalog.ts](../src/catalog/catalog.ts), [ObjectPalette.vue](../src/ui/ObjectPalette.vue)): парковка/авто, распашные и откатные ворота, калитка, баня, беседка, бассейн, барбекю, качели, теплица, грядка, ступени, колодец/септик, светильник и дождеватель с радиусом, восемь пресетов растений. Добавлены категории, поиск по названию/виду растения, переименование и удаление своих образцов.
- **Баланс территории** ([balance.ts](../src/domain/balance.ts), [BalanceDialog.vue](../src/ui/BalanceDialog.vue)): площади и проценты от участка по типам и объектам, длины линий/дорожек/оград и количество растений. Таблица доступна в инспекторе; её вывод на печатный лист остаётся в `02.6` по плану.
- **Стабильность контекстного меню** ([ContextMenu.vue](../src/ui/ContextMenu.vue)): автоматическая прокрутка инспектора больше не закрывает меню над холстом; прокрутка страницы и изменение размера окна закрывают его, как прежде.

**Проверка.** `npm run lint`, `npm run typecheck`, `npm run test` (15 файлов, 75 тестов), `npm run build` и полный `PLAYWRIGHT_CHROME_CHANNEL=1 npm run test:e2e -- --workers=3` (49 активных сценариев, один тест производительности пропущен без специального флага) прошли успешно. Для финального E2E использована временная конфигурация в `/tmp` с теми же проектами и снимками интерфейса; снимки новых сценариев просмотрены. Добавлены [landscape.test.ts](../tests/landscape.test.ts), проверка растровой подложки и `evenodd` через операторы реального PDF в [print.test.ts](../tests/print.test.ts) и четыре сценария [phase025.spec.ts](../tests/e2e/phase025.spec.ts). Сборка сохраняет предупреждение о размере чанка панели печати свыше 500 КБ.

**Решения и ограничения.** Новые поля `holes`, `smooth`, `backdrop` и `symbol` опциональны в `schemaVersion: 4`, прежние проекты открываются без миграции. Булевы операции используют уже установленный `polygon-clipping`; для вычитания/пересечения нижний по порядку отображения объект является целью, верхний — сохраняемым резаком. Сплайны хранят исходные узлы, SVG/PDF используют кубические Безье, геометрические вычисления — дискретизацию по 32 отрезка на сегмент; булевы операции с кривыми и разрезы фигур с отверстиями могут преобразовывать дуги в ломаные. Баланс включает скрытые объекты и суммирует площади без автоматического устранения перекрытий; чистые площади получаются вычитанием. Массив ограничен 1000 объектами за операцию, исходное изображение — 20 МБ. Коммиты не создавались.

**Следующий шаг.** `02.6` — экспорт PNG/SVG, пресеты видов, настраиваемый штамп и таблица баланса в PDF, построение засечкой.

## 2026-12-08 · 02.5a · готово

**Результат.** Упорядочены свойства объектов и перенесены параметры уровня проекта:
- [ObjectInspector.vue](../src/ui/ObjectInspector.vue): в начале компактный блок действий (контур, выравнивание углов, похожие объекты, пипетка, булевы операции, отражение и компоновка). Далее единая последовательность раскрывающихся разделов: «Основное» (название, тип, слой), «Геометрия» / «Параметры растения», «Перенос и поворот», «Оформление», «Размеры и подписи». Массив, Offset и сохранение образца располагаются ниже основных параметров. Габариты и площадь находятся в геометрии, координаты — в её подразделе «Положение».
- [ObjectLabelsForm.vue](../src/ui/ObjectLabelsForm.vue), [ObjectSizing.vue](../src/ui/ObjectSizing.vue), [style.css](../src/ui/style.css): «Размеры и подписи» переведены с крупного `legend` на такой же `details/summary`, как другие настройки; внутренний `fieldset` сохраняет блокировку редактирования при недоступном слое разметки. Унифицированы размер/насыщенность заголовков и отступы; вложенный редактор габаритов не создаёт лишний раскрывающийся раздел.
- [BalanceDialog.vue](../src/ui/BalanceDialog.vue), [App.vue](../src/ui/App.vue): баланс вынесен из инспектора в отдельное модальное окно по кнопке с иконкой таблицы рядом с печатью. В окне доступны итоги участка, растений и объектов, таблицы по категориям и отдельным объектам. Открытие и закрытие сохраняют выделение; хоткеи редактора блокируются до закрытия, поддерживается `Esc`.
- Растровая подложка теперь настраивается только в свойствах участка и не появляется среди свойств каждого объекта.

**Проверка.** `npm run lint`, `npm run typecheck`, `npm run test` (75 тестов), `npm run build`, полный `PLAYWRIGHT_CHROME_CHANNEL=1 npm run test:e2e -- --workers=3` (50 сценариев прошли, один тест производительности пропущен без специального флага), `git diff --check`. Новый [inspector.spec.ts](../tests/e2e/inspector.spec.ts) проверяет порядок действий и общих параметров, единый шрифт заголовков, отдельное окно баланса, сохранение выделения, блокировку удаления и закрытие по `Esc`. Проверены снимки инспектора и окна баланса; существующие сценарии подписей, массивов, компоновки и контекстного меню проходят. Сборка сохраняет предупреждение о размере чанка панели печати свыше 500 КБ.

**Следующий шаг.** Фаза `02.6` по [02-improvement-plan.md](./02-improvement-plan.md). Коммиты не создавались.

## 2026-12-08 · 02.6 · готово

**Результат.** Реализованы четыре блока фазы `02.6` по [02-improvement-plan.md](./02-improvement-plan.md):
- **PNG и SVG** ([ExportDialog.vue](../src/ui/ExportDialog.vue), [PlotCanvas.vue](../src/ui/PlotCanvas.vue), [App.vue](../src/ui/App.vue)): кнопка «PNG/SVG», экспорт всего плана или текущей области камеры, ввод ширины изображения. Используется общая сцена печати и [PrintMarkView.vue](../src/ui/PrintMarkView.vue): видимые фигуры, отверстия, кривые, штриховки, растровая подложка и подписи; SVG содержит встроенный шрифт и сохраняет векторную геометрию. Сетка, выделение и прочие элементы управления не экспортируются. Хоткеи редактора блокируются на время открытого окна.
- **Виды чертежа** ([views.ts](../src/domain/views.ts), [ViewPresets.vue](../src/ui/ViewPresets.vue), [project.ts](../src/domain/project.ts), [format.ts](../src/storage/format.ts)): раздел «Виды чертежа» над деревом слоёв; быстрые режимы «Обмерный», «Покрытия», «Посадки». Пользовательские виды сохраняют видимость категорий, групп, объектов, аннотаций и подложки; доступны применение, перезапись по имени и удаление. Операции участвуют в истории и автосохранении, блокировки не меняются.
- **Штамп и баланс в PDF** ([printSettings.ts](../src/domain/printSettings.ts), [layout.ts](../src/print/layout.ts), [PrintPanel.vue](../src/ui/PrintPanel.vue)): опциональный угловой штамп с проектом, заказчиком, датой, фактическим масштабом и номером листа; таблица баланса по категориям с площадями, долями, длинами и количеством. Место под штамп и таблицу резервируется до подбора масштаба. Настройки сохраняются при закрытии окна и повторном открытии проекта.
- **Засечка** ([triangulation.ts](../src/geometry/triangulation.ts), [CoordinateForm.vue](../src/ui/CoordinateForm.vue)): после ввода двух вершин доступен способ «Засечка», выбор двух опорных вершин строящегося контура, расстояний и стороны пересечения. Поддержаны два решения, касание и сообщения для несовместимых измерений.
- **Компоновка шапки** ([style.css](../src/ui/style.css)): разрешён перенос элементов бренда и статуса, чтобы длинное сообщение о конфликте между вкладками и кнопка создания отдельной копии не перекрывались служебными действиями.

**Проверка.** `npm run lint`, `npm run typecheck`, `npm run test` (16 файлов, 80 тестов), `npm run build`, полный `PLAYWRIGHT_CHROME_CHANNEL=1 npm run test:e2e -- --workers=3` (52 сценария прошли, один тест производительности пропущен без специального флага), `git diff --check`. Добавлены [presentation.test.ts](../tests/presentation.test.ts), проверка текста и границ реального PDF в [print.test.ts](../tests/print.test.ts), два сценария [phase026.spec.ts](../tests/e2e/phase026.spec.ts): содержимое SVG, размеры PNG, отверстия и подписи, исключение скрытых объектов, текущая область камеры, переключение видов, повторное открытие штампа и построение засечкой. PNG, предпросмотр печати и PDF после рендеринга Poppler просмотрены. Проведена самостоятельная проверка изменений. Сборка сохраняет предупреждение о размере чанка панели печати свыше 500 КБ.

**Решения и ограничения.** Новые `viewPresets`, `printSettings.stamp` и `printSettings.balance` опциональны в `schemaVersion: 4`; прежние файлы открываются без миграции. Быстрые режимы меняют категории, пользовательские виды восстанавливают также индивидуальную видимость; объекты, созданные после сохранения вида, сохраняют свою видимость. Экспорт — на белом фоне, ширина 100–8192 пикселя, высота до 8192 и площадь до 32 млн пикселей. Баланс в PDF использует те же расчёты, что окно баланса: учитывает скрытые объекты, без автоматического устранения перекрытий. Длинные строки штампа и ячеек ограничиваются шириной колонки. Засечка использует вершины текущего построения и не создаёт постоянных геометрических зависимостей.

**Следующий шаг.** Все фазы плана №02 реализованы; дальнейшие улучшения — после пользовательской приёмки. Коммиты не создавались.
