# Атлас паттернов V3

Офлайн-редактор паттернов по CSV из TradingView. Один HTML-файл, без установки,
сборки и интернета.

Репозиторий: <https://github.com/Wolfd1704/atlas_pattern_editor>

## Быстрый старт

1. Открыть `atlas_pattern_editor_v3.html` в Chrome или Edge.
2. «Данные» → «Импорт данных CSV / TSV» → выбрать CSV из TradingView.
3. Выбрать окно паттерна, разметить, сохранить в библиотеку.
4. «Библиотека» → «Резервная копия» — JSON со всеми паттернами.

Примеры CSV лежат в `Файлы\`. Для проверки подойдёт
`Файлы\atlas_BTCUSDT_5m_48.csv`.

## Документация

- `atlas_delta_export.txt` — как выгружать CSV, профиль объёма, младший ТФ,
  перенос уровней из TradingView.
- `PROJECT.md` — цель, решения, текущее состояние.
- `atlas_pvp_plan.md` — план по индикатору PVP.
- `ПЕРЕНОС-НА-ДРУГУЮ-МАШИНУ.md` — как перенести код и данные браузера.
- `AGENTS.md` — правила для агента.

## Индикатор TradingView

`atlas_pvp_levels.pine` — POC/VAH/VAL по периодам, таблица, полосы POC и экспорт
уровней в Pine Logs. `atlas_delta_export.pine` — один столбец `delta` для CSV.

## Данные

Библиотека и рабочее состояние хранятся в браузере (IndexedDB + localStorage),
в папке проекта их нет. Резервная копия — только через интерфейс приложения.

## Бэкап кода на внешний диск

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\backup.ps1
```

или двойной щелчок по `Бэкап на F.bat`. Результат:
`F:\Backup\Atlas_patterns_3_ГГГГ-ММ-ДД` + `SHA256SUMS.csv`.
