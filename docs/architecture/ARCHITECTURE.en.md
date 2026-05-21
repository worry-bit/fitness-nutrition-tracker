# Architecture

## Design Goals

This project is designed as a real local desktop tool, not a disposable web demo. The main goals are:

1. Local data ownership: meals, weight logs, and targets stay on the user's computer.
2. Evolvability: history statistics, weight charts, import/export, and installer workflows can be added later.
3. Simple distribution: the app includes UI, backend logic, SQLite initialization, and preset foods.

## High-Level Architecture

```mermaid
flowchart TB
  subgraph App["Tauri Desktop App"]
    React["React UI"]
    Commands["Tauri Commands"]
    Rust["Rust backend logic"]
    Seed["default_foods.json"]
  end

  React --> Commands
  Commands --> Rust
  Rust --> SQLite["Local SQLite database"]
  Rust --> Seed
```

## Why This Stack

### React

React owns the user experience: target editing, daily intake, history review, database viewer, and food-library management. It also provides instant UI feedback when users enter grams for a food item.

### Tauri

Tauri provides the desktop shell and command bridge. Compared with a browser-only app, it is easier to distribute to non-technical users as a desktop application.

### Rust

Rust owns database initialization, validation, weekly target-change limits, gap conversions, history queries, and paginated table reads. Keeping these rules in the backend makes them easier to test and less dependent on browser state.

### SQLite

SQLite is a local single-file database. It is a good fit for a personal tracker because users do not need a server or a separate database installation.

### default_foods.json

Preset foods are shipped as a JSON file. On startup, the backend inserts missing preset foods but does not overwrite user-edited or deleted foods.

## Data Flow

```mermaid
sequenceDiagram
  participant U as User
  participant R as React
  participant T as Tauri Command
  participant B as Rust
  participant D as SQLite

  U->>R: Select food and enter grams
  R->>R: Preview nutrients instantly
  U->>R: Confirm item
  R->>T: upsert_meal_item
  T->>B: Invoke Rust command
  B->>D: Persist meal_items
  B->>D: Update meals.confirmed_at
  B-->>R: Return meals
  R->>T: get_today_summary
  B->>D: Aggregate confirmed items
  B-->>R: Return target, consumed, remaining, conversions
```

## Core Tables

| Table | Purpose |
| --- | --- |
| `foods` | Food library with nutrition values, category, preset source, and gap-conversion visibility |
| `meals` | Daily meals with date, name, status, and intake time |
| `meal_items` | Food items inside meals with grams and computed nutrition |
| `macro_targets` | Current weight and macro ratios |
| `target_change_logs` | Weekly target-change count tracking |
| `weight_logs` | Weight history for future trend charts |

## Boundaries

- React handles interaction and instant preview.
- Rust handles persistence, validation, and consistency.
- SQLite stores only local user data.
- Preset foods are app reference data, not personal data.

## Future Extensions

- Weight trend chart from `weight_logs`.
- Weekly and monthly nutrition reports.
- Food library and history import/export.
- Apple Developer ID signing, notarization, and release automation.
