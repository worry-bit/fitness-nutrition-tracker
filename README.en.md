# Fitness Nutrition Tracker

English | [中文](./README.md)

A local-first desktop nutrition tracker for fitness, fat loss, and daily meal logging. It calculates daily macro targets from body weight and `g/kg` ratios, records meal intake, and converts the remaining protein, carbs, and fat into grams of real foods.

![Calculator screen](./docs/screenshots/calculator.png)

## Highlights

- Local-first storage: no account, no cloud sync, no remote server.
- Desktop app: built with Tauri and packaged as a macOS `.app`.
- SQLite persistence: foods, meals, meal items, targets, target changes, and weight logs are stored locally.
- Preset food library: common single-ingredient foods are imported on first launch; later updates only add missing presets and never overwrite user-edited foods.
- Meal logging: default meals are "First meal" and "Second meal" in the Chinese UI; users can add, rename, edit, and delete meals.
- Gap conversion: users choose both the food category and whether that food should appear in macro gap conversion results.
- History review: view recent 7-day meal history or a selected 7-day date window.
- Database viewer: inspect local SQLite tables and paginated table data directly in the app.

## Download

Recommended distribution path:

- GitHub Releases: <https://github.com/worry-bit/fitness-nutrition-tracker/releases>
- macOS users can download the `.zip`, unzip it, and open `健身饮食记录计算器.app`.
- For broad public distribution, Apple Developer ID signing and notarization should be added.

Local build output:

```text
src-tauri/target/release/bundle/macos/健身饮食记录计算器.app
```

## Privacy

The app does not use cloud accounts, remote servers, or telemetry. Data is stored in a local SQLite file:

```text
~/Library/Application Support/com.wangrui.fitness-nutrition-tracker/nutrition.sqlite3
```

Only preset food references are bundled with the app. Personal meal logs, weight logs, and history records are never bundled.

## Main Modules

### Calculator

- Configure body weight and protein/carbs/fat `g/kg` ratios.
- Calculate daily macro and calorie targets.
- Limit target changes to 3 per Monday-to-Sunday week.
- Show consumed macros, remaining macros, and food-based gap conversions.

### Daily Intake

- Start with two default meals.
- Add extra meals with friendly generated names.
- Rename meals, delete meals, and add multiple food items per meal.
- Confirmed food items are persisted and locked until edited again.

### Food Library

- Foods are displayed by category: protein, carbs, fat, fiber & vitamins.
- Each food can be edited or removed.
- Hovering a food shows per-100g nutrition values.
- Food category and gap-conversion visibility are controlled separately.
- Energy entry includes a `kJ -> kcal` converter.

### History

- Default view shows the latest 7 days.
- Selecting a date shows a 7-day window: 2 days before, selected day, and 4 days after.
- Each day shows meals, food items, nutrients, calories, and intake time.

### Database Viewer

- Shows SQLite tables, columns, and row counts.
- Row-count buttons open paginated table-data modals.

## Architecture

```mermaid
flowchart LR
  User["User"] --> UI["React UI"]
  UI --> Tauri["Tauri Command API"]
  Tauri --> Rust["Rust backend"]
  Rust --> SQLite["Local SQLite database"]
  Rust --> Seed["default_foods.json presets"]

  subgraph Desktop["Desktop App"]
    UI
    Tauri
    Rust
  end
```

See [Architecture](./docs/architecture/ARCHITECTURE.en.md).

## Development

```bash
npm install
npm run dev -- --host 127.0.0.1
```

Browser development mode uses localStorage as a mock fallback. Tauri desktop mode uses SQLite.

## Desktop Build

```bash
npm run tauri:build
```

Validation commands:

```bash
npm test
cargo test --manifest-path src-tauri/Cargo.toml
npm run build
cargo check --manifest-path src-tauri/Cargo.toml
npm run tauri:build
```

## Notes

- [Design and implementation notes](./docs/NOTES.en.md)
- [中文架构文档](./docs/architecture/ARCHITECTURE.zh-CN.md)

## Roadmap

- Weight trend chart.
- Weekly nutrition reports.
- Food library import/export.
- macOS signing and notarization.
- Windows packaging.

## License

MIT License. See [LICENSE](./LICENSE).
