use chrono::{Datelike, Local, NaiveDate, NaiveDateTime};
use rusqlite::{params, types::ValueRef, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::fs;
use std::sync::Mutex;
use tauri::{Manager, State};
use thiserror::Error;

type AppResult<T> = Result<T, AppError>;

#[derive(Debug, Error)]
enum AppError {
    #[error("database error: {0}")]
    Db(#[from] rusqlite::Error),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("{0}")]
    Validation(String),
}

impl serde::Serialize for AppError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::ser::Serializer,
    {
        serializer.serialize_str(&self.to_string())
    }
}

struct AppDb {
    conn: Mutex<Connection>,
}

#[derive(Debug, Serialize)]
struct Food {
    id: i64,
    name: String,
    conversion_category: String,
    gap_conversion_enabled: bool,
    source: String,
    preset_key: Option<String>,
    protein_per_100g: f64,
    carbs_per_100g: f64,
    fat_per_100g: f64,
    calories_per_100g: f64,
    created_at: String,
    updated_at: String,
}

#[derive(Debug, Deserialize)]
struct NewFood {
    name: String,
    conversion_category: String,
    gap_conversion_enabled: bool,
    protein_per_100g: f64,
    carbs_per_100g: f64,
    fat_per_100g: f64,
    calories_per_100g: f64,
}

#[derive(Debug, Deserialize)]
struct UpdateFoodInput {
    id: i64,
    name: String,
    conversion_category: String,
    gap_conversion_enabled: bool,
    protein_per_100g: f64,
    carbs_per_100g: f64,
    fat_per_100g: f64,
    calories_per_100g: f64,
}

#[derive(Debug, Deserialize)]
struct PresetFood {
    preset_key: String,
    name: String,
    conversion_category: String,
    gap_conversion_enabled: bool,
    protein_per_100g: f64,
    carbs_per_100g: f64,
    fat_per_100g: f64,
    calories_per_100g: f64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
struct MacroTarget {
    id: i64,
    weight_kg: f64,
    protein_ratio: f64,
    carbs_ratio: f64,
    fat_ratio: f64,
    protein_target: f64,
    carbs_target: f64,
    fat_target: f64,
    weekly_target_change_used: i64,
    weekly_target_change_remaining: i64,
    week_start: String,
    week_end: String,
    updated_at: String,
}

#[derive(Debug, Deserialize)]
struct TargetInput {
    weight_kg: f64,
    protein_ratio: f64,
    carbs_ratio: f64,
    fat_ratio: f64,
}

#[derive(Debug, Serialize)]
struct MealItem {
    id: i64,
    meal_id: i64,
    food_id: i64,
    food_name: String,
    grams: f64,
    protein: f64,
    carbs: f64,
    fat: f64,
    calories: f64,
    confirmed: bool,
    created_at: String,
}

#[derive(Debug, Serialize)]
struct Meal {
    id: i64,
    date: String,
    name: String,
    confirmed: bool,
    confirmed_at: Option<String>,
    created_at: String,
    items: Vec<MealItem>,
}

#[derive(Debug, Deserialize)]
struct UpsertMealItemInput {
    id: Option<i64>,
    meal_id: i64,
    food_id: i64,
    grams: f64,
    confirmed: bool,
}

#[derive(Debug, Serialize, Default, Clone)]
struct MacroTotals {
    protein: f64,
    carbs: f64,
    fat: f64,
    calories: f64,
}

#[derive(Debug, Serialize)]
struct ConversionResult {
    food_name: String,
    grams: Option<f64>,
    calories: Option<f64>,
    missing: bool,
}

#[derive(Debug, Serialize)]
struct Summary {
    date: String,
    target: MacroTarget,
    consumed: MacroTotals,
    remaining: MacroTotals,
    carb_conversions: Vec<ConversionResult>,
    protein_conversions: Vec<ConversionResult>,
    fat_conversions: Vec<ConversionResult>,
}

#[derive(Debug, Serialize)]
struct HistoryDay {
    date: String,
    meal_count: i64,
    totals: MacroTotals,
    meals: Vec<Meal>,
}

#[derive(Debug, Serialize)]
struct DbColumnInfo {
    name: String,
    data_type: String,
    not_null: bool,
    primary_key: bool,
}

#[derive(Debug, Serialize)]
struct DbTableInfo {
    name: String,
    row_count: i64,
    columns: Vec<DbColumnInfo>,
}

#[derive(Debug, Serialize)]
struct DbTableData {
    name: String,
    columns: Vec<String>,
    rows: Vec<Vec<Option<String>>>,
    total_rows: i64,
    page: i64,
    page_size: i64,
    total_pages: i64,
}

const DEFAULT_MEALS: [&str; 2] = ["第一餐", "第二餐"];
const DEFAULT_FOODS_JSON: &str = include_str!("../default_foods.json");
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let app_dir = app.path().app_data_dir().unwrap_or_else(|_| {
                dirs::data_local_dir()
                    .unwrap()
                    .join("fitness-nutrition-tracker")
            });
            fs::create_dir_all(&app_dir)?;
            let conn = Connection::open(app_dir.join("nutrition.sqlite3"))?;
            init_db(&conn)?;
            app.manage(AppDb {
                conn: Mutex::new(conn),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_foods,
            create_food,
            update_food,
            delete_food,
            get_target,
            update_target,
            get_today_meals,
            add_meal,
            rename_meal,
            delete_meal,
            upsert_meal_item,
            delete_meal_item,
            confirm_meal,
            clear_today_intake,
            get_today_summary,
            list_history,
            delete_history_day,
            get_database_info,
            get_table_data
        ])
        .run(tauri::generate_context!())
        .expect("failed to run app");
}

fn init_db(conn: &Connection) -> AppResult<()> {
    conn.execute_batch(
        "
        PRAGMA foreign_keys = ON;
        CREATE TABLE IF NOT EXISTS foods (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            conversion_category TEXT NOT NULL DEFAULT 'carbs',
            gap_conversion_enabled INTEGER NOT NULL DEFAULT 1,
            source TEXT NOT NULL DEFAULT 'custom',
            preset_key TEXT,
            protein_per_100g REAL NOT NULL,
            carbs_per_100g REAL NOT NULL,
            fat_per_100g REAL NOT NULL,
            calories_per_100g REAL NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL DEFAULT '',
            deleted_at TEXT
        );
        CREATE TABLE IF NOT EXISTS macro_targets (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            weight_kg REAL NOT NULL,
            protein_ratio REAL NOT NULL,
            carbs_ratio REAL NOT NULL,
            fat_ratio REAL NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS weight_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            weight_kg REAL NOT NULL,
            recorded_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS target_change_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            weight_kg REAL NOT NULL,
            protein_ratio REAL NOT NULL,
            carbs_ratio REAL NOT NULL,
            fat_ratio REAL NOT NULL,
            recorded_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS meals (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            date TEXT NOT NULL,
            name TEXT NOT NULL,
            confirmed INTEGER NOT NULL DEFAULT 0,
            confirmed_at TEXT,
            created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS meal_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            meal_id INTEGER NOT NULL REFERENCES meals(id) ON DELETE CASCADE,
            food_id INTEGER NOT NULL REFERENCES foods(id),
            grams REAL NOT NULL,
            protein REAL NOT NULL,
            carbs REAL NOT NULL,
            fat REAL NOT NULL,
            calories REAL NOT NULL,
            confirmed INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        );
        ",
    )?;
    ensure_column(conn, "foods", "deleted_at", "TEXT")?;
    ensure_column(
        conn,
        "foods",
        "conversion_category",
        "TEXT NOT NULL DEFAULT 'carbs'",
    )?;
    ensure_column(
        conn,
        "foods",
        "gap_conversion_enabled",
        "INTEGER NOT NULL DEFAULT 1",
    )?;
    ensure_column(conn, "foods", "updated_at", "TEXT NOT NULL DEFAULT ''")?;
    migrate_foods_unique_constraint(conn)?;
    ensure_column(conn, "foods", "source", "TEXT NOT NULL DEFAULT 'custom'")?;
    ensure_column(conn, "foods", "preset_key", "TEXT")?;
    conn.execute(
        "UPDATE foods SET gap_conversion_enabled = 0 WHERE conversion_category = 'none'",
        [],
    )?;
    conn.execute(
        "UPDATE foods SET conversion_category = 'fiber_vitamin' WHERE conversion_category = 'none'",
        [],
    )?;
    conn.execute("UPDATE foods SET source = 'custom' WHERE source = ''", [])?;
    conn.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_foods_active_name ON foods(name) WHERE deleted_at IS NULL",
        [],
    )?;
    conn.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_foods_preset_key ON foods(preset_key) WHERE preset_key IS NOT NULL",
        [],
    )?;
    conn.execute(
        "UPDATE foods SET updated_at = created_at WHERE updated_at = ''",
        [],
    )?;
    seed_preset_foods(conn)?;
    conn.execute(
        "UPDATE meals SET name = '第一餐' WHERE name IN ('早餐', '练前餐')",
        [],
    )?;
    conn.execute(
        "UPDATE meals SET name = '第二餐' WHERE name IN ('午餐', '练后餐')",
        [],
    )?;
    conn.execute(
        "UPDATE meals SET name = '偷偷小吃一顿' WHERE name IN ('晚餐', '补充餐')",
        [],
    )?;
    migrate_legacy_snack_meal_names(conn)?;

    let target_count: i64 =
        conn.query_row("SELECT COUNT(*) FROM macro_targets", [], |row| row.get(0))?;
    if target_count == 0 {
        let now = now_string();
        conn.execute(
            "INSERT INTO macro_targets (id, weight_kg, protein_ratio, carbs_ratio, fat_ratio, updated_at)
             VALUES (1, 70, 1.6, 3.0, 0.8, ?1)",
            params![now],
        )?;
    }
    Ok(())
}

fn migrate_foods_unique_constraint(conn: &Connection) -> AppResult<()> {
    let table_sql: String = conn.query_row(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'foods'",
        [],
        |row| row.get(0),
    )?;
    if !table_sql.contains("name TEXT NOT NULL UNIQUE") {
        return Ok(());
    }
    conn.execute_batch(
        "
        PRAGMA foreign_keys = OFF;
        BEGIN;
        CREATE TABLE foods_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            conversion_category TEXT NOT NULL DEFAULT 'carbs',
            gap_conversion_enabled INTEGER NOT NULL DEFAULT 1,
            source TEXT NOT NULL DEFAULT 'custom',
            preset_key TEXT,
            protein_per_100g REAL NOT NULL,
            carbs_per_100g REAL NOT NULL,
            fat_per_100g REAL NOT NULL,
            calories_per_100g REAL NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL DEFAULT '',
            deleted_at TEXT
        );
        INSERT INTO foods_new
            (id, name, conversion_category, gap_conversion_enabled, source, preset_key, protein_per_100g, carbs_per_100g, fat_per_100g, calories_per_100g, created_at, updated_at, deleted_at)
        SELECT
            id,
            name,
            CASE WHEN conversion_category = 'none' THEN 'fiber_vitamin' ELSE conversion_category END,
            CASE WHEN conversion_category = 'none' THEN 0 ELSE 1 END,
            'custom',
            NULL,
            protein_per_100g,
            carbs_per_100g,
            fat_per_100g,
            calories_per_100g,
            created_at,
            updated_at,
            deleted_at
        FROM foods;
        DROP TABLE foods;
        ALTER TABLE foods_new RENAME TO foods;
        COMMIT;
        PRAGMA foreign_keys = ON;
        ",
    )?;
    Ok(())
}

fn ensure_column(conn: &Connection, table: &str, column: &str, data_type: &str) -> AppResult<()> {
    let mut stmt = conn.prepare(&format!("PRAGMA table_info({})", quote_identifier(table)))?;
    let exists = stmt
        .query_map([], |row| row.get::<_, String>(1))?
        .collect::<Result<Vec<_>, _>>()?
        .iter()
        .any(|name| name == column);
    if !exists {
        conn.execute(
            &format!(
                "ALTER TABLE {} ADD COLUMN {} {}",
                quote_identifier(table),
                quote_identifier(column),
                data_type
            ),
            [],
        )?;
    }
    Ok(())
}

fn migrate_legacy_snack_meal_names(conn: &Connection) -> AppResult<()> {
    let mut stmt = conn.prepare("SELECT id, name FROM meals WHERE name LIKE '加餐 %'")?;
    let legacy_meals = stmt
        .query_map([], |row| {
            Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    for (id, name) in legacy_meals {
        if let Ok(value) = name.trim_start_matches("加餐 ").trim().parse::<i64>() {
            let snack_index = value + 2;
            if snack_index > 0 {
                conn.execute(
                    "UPDATE meals SET name = ?1 WHERE id = ?2",
                    params![format!("偷偷小吃{}顿", chinese_count(snack_index)), id],
                )?;
            }
        }
    }
    Ok(())
}

fn chinese_count(value: i64) -> String {
    match value {
        1 => "一".to_string(),
        2 => "两".to_string(),
        3 => "三".to_string(),
        4 => "四".to_string(),
        5 => "五".to_string(),
        6 => "六".to_string(),
        7 => "七".to_string(),
        8 => "八".to_string(),
        9 => "九".to_string(),
        10 => "十".to_string(),
        _ => value.to_string(),
    }
}

fn seed_preset_foods(conn: &Connection) -> AppResult<()> {
    let presets: Vec<PresetFood> = serde_json::from_str(DEFAULT_FOODS_JSON)
        .map_err(|err| AppError::Validation(format!("预制食物配置解析失败: {}", err)))?;
    let now = now_string();
    for preset in presets {
        validate_food_values(
            &preset.name,
            &preset.conversion_category,
            preset.protein_per_100g,
            preset.carbs_per_100g,
            preset.fat_per_100g,
            preset.calories_per_100g,
        )?;
        let existing_by_key: i64 = conn.query_row(
            "SELECT COUNT(*) FROM foods WHERE preset_key = ?1",
            params![preset.preset_key],
            |row| row.get(0),
        )?;
        if existing_by_key > 0 {
            continue;
        }
        let active_same_name: i64 = conn.query_row(
            "SELECT COUNT(*) FROM foods WHERE name = ?1 AND deleted_at IS NULL",
            params![preset.name.trim()],
            |row| row.get(0),
        )?;
        if active_same_name > 0 {
            continue;
        }
        conn.execute(
            "INSERT INTO foods
             (name, conversion_category, gap_conversion_enabled, source, preset_key, protein_per_100g, carbs_per_100g, fat_per_100g, calories_per_100g, created_at, updated_at, deleted_at)
             VALUES (?1, ?2, ?3, 'preset', ?4, ?5, ?6, ?7, ?8, ?9, ?9, NULL)",
            params![
                preset.name.trim(),
                preset.conversion_category,
                gap_enabled_for_category(&preset.conversion_category, preset.gap_conversion_enabled),
                preset.preset_key,
                preset.protein_per_100g,
                preset.carbs_per_100g,
                preset.fat_per_100g,
                preset.calories_per_100g,
                now
            ],
        )?;
    }
    Ok(())
}

#[tauri::command]
fn list_foods(db: State<AppDb>) -> AppResult<Vec<Food>> {
    let conn = db.conn.lock().unwrap();
    list_foods_conn(&conn)
}

fn list_foods_conn(conn: &Connection) -> AppResult<Vec<Food>> {
    let mut stmt = conn.prepare(
        "SELECT id, name, conversion_category, gap_conversion_enabled, source, preset_key, protein_per_100g, carbs_per_100g, fat_per_100g, calories_per_100g, created_at, updated_at
         FROM foods WHERE deleted_at IS NULL ORDER BY updated_at DESC, id DESC",
    )?;
    let foods = stmt
        .query_map([], |row| {
            Ok(Food {
                id: row.get(0)?,
                name: row.get(1)?,
                conversion_category: row.get(2)?,
                gap_conversion_enabled: row.get(3)?,
                source: row.get(4)?,
                preset_key: row.get(5)?,
                protein_per_100g: row.get(6)?,
                carbs_per_100g: row.get(7)?,
                fat_per_100g: row.get(8)?,
                calories_per_100g: row.get(9)?,
                created_at: row.get(10)?,
                updated_at: row.get(11)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(foods)
}

#[tauri::command]
fn create_food(db: State<AppDb>, input: NewFood) -> AppResult<Food> {
    validate_food(&input)?;
    let conn = db.conn.lock().unwrap();
    let now = now_string();
    let existing_id: Option<i64> = conn
        .query_row(
            "SELECT id FROM foods WHERE name = ?1 AND deleted_at IS NULL",
            params![input.name.trim()],
            |row| row.get(0),
        )
        .optional()?;
    if let Some(id) = existing_id {
        conn.execute(
            "UPDATE foods
             SET conversion_category = ?1, gap_conversion_enabled = ?2, protein_per_100g = ?3, carbs_per_100g = ?4, fat_per_100g = ?5,
                 calories_per_100g = ?6, updated_at = ?7, deleted_at = NULL
             WHERE id = ?8",
            params![
                input.conversion_category,
                gap_enabled_for_category(&input.conversion_category, input.gap_conversion_enabled),
                input.protein_per_100g,
                input.carbs_per_100g,
                input.fat_per_100g,
                input.calories_per_100g,
                now,
                id
            ],
        )?;
        return get_food_by_id(&conn, id);
    }
    conn.execute(
        "INSERT INTO foods (name, conversion_category, gap_conversion_enabled, source, preset_key, protein_per_100g, carbs_per_100g, fat_per_100g, calories_per_100g, created_at, updated_at, deleted_at)
         VALUES (?1, ?2, ?3, 'custom', NULL, ?4, ?5, ?6, ?7, ?8, ?9, NULL)",
        params![
            input.name.trim(),
            input.conversion_category,
            gap_enabled_for_category(&input.conversion_category, input.gap_conversion_enabled),
            input.protein_per_100g,
            input.carbs_per_100g,
            input.fat_per_100g,
            input.calories_per_100g,
            now,
            now
        ],
    )?;
    let id = conn.last_insert_rowid();
    get_food_by_id(&conn, id)
}

#[tauri::command]
fn update_food(db: State<AppDb>, input: UpdateFoodInput) -> AppResult<Food> {
    let conn = db.conn.lock().unwrap();
    update_food_conn(&conn, &input)
}

fn update_food_conn(conn: &Connection, input: &UpdateFoodInput) -> AppResult<Food> {
    validate_food_values(
        &input.name,
        &input.conversion_category,
        input.protein_per_100g,
        input.carbs_per_100g,
        input.fat_per_100g,
        input.calories_per_100g,
    )?;
    let duplicate_id: Option<i64> = conn
        .query_row(
            "SELECT id FROM foods WHERE name = ?1 AND id != ?2 AND deleted_at IS NULL",
            params![input.name.trim(), input.id],
            |row| row.get(0),
        )
        .optional()?;
    if duplicate_id.is_some() {
        return Err(AppError::Validation(
            "食物名称已经存在，不能改成重复名称。".to_string(),
        ));
    }
    let now = now_string();
    let changed = conn.execute(
        "UPDATE foods
         SET name = ?1, conversion_category = ?2, gap_conversion_enabled = ?3, protein_per_100g = ?4, carbs_per_100g = ?5,
             fat_per_100g = ?6, calories_per_100g = ?7, updated_at = ?8, deleted_at = NULL
         WHERE id = ?9",
        params![
            input.name.trim(),
            input.conversion_category,
            gap_enabled_for_category(&input.conversion_category, input.gap_conversion_enabled),
            input.protein_per_100g,
            input.carbs_per_100g,
            input.fat_per_100g,
            input.calories_per_100g,
            now,
            input.id
        ],
    )?;
    if changed == 0 {
        return Err(AppError::Validation("食物不存在，无法更新。".to_string()));
    }
    get_food_by_id(conn, input.id)
}

#[tauri::command]
fn delete_food(db: State<AppDb>, food_id: i64) -> AppResult<Vec<Food>> {
    let conn = db.conn.lock().unwrap();
    delete_food_conn(&conn, food_id)?;
    list_foods_conn(&conn)
}

fn delete_food_conn(conn: &Connection, food_id: i64) -> AppResult<()> {
    let changed = conn.execute(
        "UPDATE foods SET deleted_at = ?1 WHERE id = ?2",
        params![now_string(), food_id],
    )?;
    if changed == 0 {
        return Err(AppError::Validation("食物不存在，无法移除。".to_string()));
    }
    Ok(())
}

#[tauri::command]
fn get_target(db: State<AppDb>) -> AppResult<MacroTarget> {
    let conn = db.conn.lock().unwrap();
    read_target(&conn)
}

#[tauri::command]
fn update_target(db: State<AppDb>, input: TargetInput) -> AppResult<MacroTarget> {
    validate_target(&input)?;
    let conn = db.conn.lock().unwrap();
    update_target_conn(&conn, &input)
}

fn update_target_conn(conn: &Connection, input: &TargetInput) -> AppResult<MacroTarget> {
    validate_target(input)?;
    let existing = read_target(conn)?;
    let target_changed = target_changed(&existing, input);
    let weight_changed = (existing.weight_kg - input.weight_kg).abs() > 0.001;
    if target_changed {
        let (week_start, week_end) = current_week_bounds();
        let changes_this_week = target_changes_this_week(conn, &week_start, &week_end)?;
        if changes_this_week >= 3 {
            return Err(AppError::Validation(
                "本周修改次数已经用完请下周一0点之后再修改。".to_string(),
            ));
        }
        let now = now_string();
        conn.execute(
            "INSERT INTO target_change_logs (weight_kg, protein_ratio, carbs_ratio, fat_ratio, recorded_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                input.weight_kg,
                input.protein_ratio,
                input.carbs_ratio,
                input.fat_ratio,
                now
            ],
        )?;
        if weight_changed {
            conn.execute(
                "INSERT INTO weight_logs (weight_kg, recorded_at) VALUES (?1, ?2)",
                params![input.weight_kg, now],
            )?;
        }
        conn.execute(
            "UPDATE macro_targets
             SET weight_kg = ?1, protein_ratio = ?2, carbs_ratio = ?3, fat_ratio = ?4, updated_at = ?5
             WHERE id = 1",
            params![
                input.weight_kg,
                input.protein_ratio,
                input.carbs_ratio,
                input.fat_ratio,
                now
            ],
        )?;
    }
    read_target(conn)
}

#[tauri::command]
fn get_today_meals(db: State<AppDb>) -> AppResult<Vec<Meal>> {
    let conn = db.conn.lock().unwrap();
    ensure_default_meals(&conn, &today_string())?;
    list_meals_by_date(&conn, &today_string())
}

#[tauri::command]
fn add_meal(db: State<AppDb>, name: String) -> AppResult<Vec<Meal>> {
    let conn = db.conn.lock().unwrap();
    let date = today_string();
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(AppError::Validation("餐次名称不能为空。".to_string()));
    }
    conn.execute(
        "INSERT INTO meals (date, name, confirmed, created_at) VALUES (?1, ?2, 0, ?3)",
        params![date, trimmed, now_string()],
    )?;
    list_meals_by_date(&conn, &today_string())
}

#[tauri::command]
fn rename_meal(db: State<AppDb>, meal_id: i64, name: String) -> AppResult<Vec<Meal>> {
    let conn = db.conn.lock().unwrap();
    rename_meal_conn(&conn, meal_id, &name)?;
    list_meals_by_date(&conn, &today_string())
}

fn rename_meal_conn(conn: &Connection, meal_id: i64, name: &str) -> AppResult<()> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(AppError::Validation("餐次名称不能为空。".to_string()));
    }
    let changed = conn.execute(
        "UPDATE meals SET name = ?1 WHERE id = ?2",
        params![trimmed, meal_id],
    )?;
    if changed == 0 {
        return Err(AppError::Validation(
            "餐次不存在，无法修改名称。".to_string(),
        ));
    }
    Ok(())
}

#[tauri::command]
fn delete_meal(db: State<AppDb>, meal_id: i64) -> AppResult<Vec<Meal>> {
    let conn = db.conn.lock().unwrap();
    delete_meal_conn(&conn, meal_id)?;
    list_meals_by_date(&conn, &today_string())
}

fn delete_meal_conn(conn: &Connection, meal_id: i64) -> AppResult<()> {
    let changed = conn.execute("DELETE FROM meals WHERE id = ?1", params![meal_id])?;
    if changed == 0 {
        return Err(AppError::Validation("餐次不存在，无法移除。".to_string()));
    }
    Ok(())
}

#[tauri::command]
fn upsert_meal_item(db: State<AppDb>, input: UpsertMealItemInput) -> AppResult<Vec<Meal>> {
    let conn = db.conn.lock().unwrap();
    upsert_meal_item_conn(&conn, &input, &today_string())
}

fn upsert_meal_item_conn(
    conn: &Connection,
    input: &UpsertMealItemInput,
    date: &str,
) -> AppResult<Vec<Meal>> {
    if !input.grams.is_finite() || input.grams <= 0.0 || input.grams > 10000.0 {
        return Err(AppError::Validation(
            "克数必须大于0且不超过10000。".to_string(),
        ));
    }
    let food = get_food_by_id(conn, input.food_id)?;
    let deleted_at: Option<String> = conn.query_row(
        "SELECT deleted_at FROM foods WHERE id = ?1",
        params![input.food_id],
        |row| row.get(0),
    )?;
    if deleted_at.is_some() {
        return Err(AppError::Validation(
            "该食物已删除，不能再用于新增记录。".to_string(),
        ));
    }
    let protein = food.protein_per_100g * input.grams / 100.0;
    let carbs = food.carbs_per_100g * input.grams / 100.0;
    let fat = food.fat_per_100g * input.grams / 100.0;
    let calories = food.calories_per_100g * input.grams / 100.0;
    if let Some(id) = input.id {
        let changed = conn.execute(
            "UPDATE meal_items
             SET food_id = ?1, grams = ?2, protein = ?3, carbs = ?4, fat = ?5, calories = ?6, confirmed = ?7
             WHERE id = ?8",
            params![
                input.food_id,
                input.grams,
                protein,
                carbs,
                fat,
                calories,
                input.confirmed as i32,
                id
            ],
        )?;
        if changed == 0 {
            return Err(AppError::Validation(
                "食物记录不存在，无法更新。".to_string(),
            ));
        }
    } else {
        conn.execute(
            "INSERT INTO meal_items (meal_id, food_id, grams, protein, carbs, fat, calories, confirmed, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                input.meal_id,
                input.food_id,
                input.grams,
                protein,
                carbs,
                fat,
                calories,
                input.confirmed as i32,
                now_string()
            ],
        )?;
    }
    if input.confirmed {
        conn.execute(
            "UPDATE meals SET confirmed = 1, confirmed_at = ?1 WHERE id = ?2",
            params![now_string(), input.meal_id],
        )?;
    }
    list_meals_by_date(conn, date)
}

#[tauri::command]
fn delete_meal_item(db: State<AppDb>, item_id: i64) -> AppResult<Vec<Meal>> {
    let conn = db.conn.lock().unwrap();
    delete_meal_item_conn(&conn, item_id)?;
    list_meals_by_date(&conn, &today_string())
}

fn delete_meal_item_conn(conn: &Connection, item_id: i64) -> AppResult<()> {
    let changed = conn.execute("DELETE FROM meal_items WHERE id = ?1", params![item_id])?;
    if changed == 0 {
        return Err(AppError::Validation(
            "食物记录不存在，无法移除。".to_string(),
        ));
    }
    Ok(())
}

#[tauri::command]
fn confirm_meal(db: State<AppDb>, meal_id: i64) -> AppResult<Vec<Meal>> {
    let conn = db.conn.lock().unwrap();
    conn.execute(
        "UPDATE meals SET confirmed = 1, confirmed_at = ?1 WHERE id = ?2",
        params![now_string(), meal_id],
    )?;
    list_meals_by_date(&conn, &today_string())
}

#[tauri::command]
fn clear_today_intake(db: State<AppDb>) -> AppResult<Vec<Meal>> {
    let conn = db.conn.lock().unwrap();
    let date = today_string();
    conn.execute("DELETE FROM meals WHERE date = ?1", params![date])?;
    ensure_default_meals(&conn, &date)?;
    list_meals_by_date(&conn, &date)
}

#[tauri::command]
fn get_today_summary(db: State<AppDb>) -> AppResult<Summary> {
    let conn = db.conn.lock().unwrap();
    let date = today_string();
    let target = read_target(&conn)?;
    let consumed = read_consumed_totals(&conn, &date)?;
    let remaining = MacroTotals {
        protein: (target.protein_target - consumed.protein).max(0.0),
        carbs: (target.carbs_target - consumed.carbs).max(0.0),
        fat: (target.fat_target - consumed.fat).max(0.0),
        calories: 0.0,
    };
    Ok(Summary {
        date,
        target,
        consumed,
        remaining: remaining.clone(),
        carb_conversions: build_conversions(&conn, "carbs", remaining.carbs, "carbs")?,
        protein_conversions: build_conversions(&conn, "protein", remaining.protein, "protein")?,
        fat_conversions: build_conversions(&conn, "fat", remaining.fat, "fat")?,
    })
}

#[tauri::command]
fn list_history(
    db: State<AppDb>,
    start_date: String,
    end_date: String,
) -> AppResult<Vec<HistoryDay>> {
    let conn = db.conn.lock().unwrap();
    list_history_conn(&conn, &start_date, &end_date)
}

fn list_history_conn(
    conn: &Connection,
    start_date: &str,
    end_date: &str,
) -> AppResult<Vec<HistoryDay>> {
    let mut stmt = conn.prepare(
        "SELECT DISTINCT date FROM meals
         WHERE date >= ?1 AND date <= ?2
         ORDER BY date DESC",
    )?;
    let dates = stmt
        .query_map(params![start_date, end_date], |row| row.get::<_, String>(0))?
        .collect::<Result<Vec<_>, _>>()?;

    dates
        .into_iter()
        .map(|date| {
            let meals = list_meals_by_date(&conn, &date)?;
            let totals = read_consumed_totals(&conn, &date)?;
            Ok(HistoryDay {
                date,
                meal_count: meals.len() as i64,
                totals,
                meals,
            })
        })
        .collect()
}

#[tauri::command]
fn delete_history_day(db: State<AppDb>, date: String) -> AppResult<Vec<HistoryDay>> {
    let conn = db.conn.lock().unwrap();
    delete_history_day_conn(&conn, &date)?;
    list_history_conn(&conn, &date, &date)
}

fn delete_history_day_conn(conn: &Connection, date: &str) -> AppResult<()> {
    let changed = conn.execute("DELETE FROM meals WHERE date = ?1", params![date])?;
    if changed == 0 {
        return Err(AppError::Validation(
            "该日期没有可移除的饮食记录。".to_string(),
        ));
    }
    Ok(())
}

#[tauri::command]
fn get_database_info(db: State<AppDb>) -> AppResult<Vec<DbTableInfo>> {
    let conn = db.conn.lock().unwrap();
    let mut stmt = conn.prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )?;
    let table_names = stmt
        .query_map([], |row| row.get::<_, String>(0))?
        .collect::<Result<Vec<_>, _>>()?;

    table_names
        .into_iter()
        .map(|name| {
            let row_count: i64 = conn.query_row(
                &format!("SELECT COUNT(*) FROM {}", quote_identifier(&name)),
                [],
                |row| row.get(0),
            )?;
            let mut column_stmt =
                conn.prepare(&format!("PRAGMA table_info({})", quote_identifier(&name)))?;
            let columns = column_stmt
                .query_map([], |row| {
                    Ok(DbColumnInfo {
                        name: row.get(1)?,
                        data_type: row.get(2)?,
                        not_null: row.get::<_, i32>(3)? == 1,
                        primary_key: row.get::<_, i32>(5)? == 1,
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(DbTableInfo {
                name,
                row_count,
                columns,
            })
        })
        .collect()
}

#[tauri::command]
fn get_table_data(
    db: State<AppDb>,
    table_name: String,
    page: i64,
    page_size: i64,
) -> AppResult<DbTableData> {
    let conn = db.conn.lock().unwrap();
    read_table_data(&conn, &table_name, page, page_size)
}

fn read_table_data(
    conn: &Connection,
    table_name: &str,
    page: i64,
    page_size: i64,
) -> AppResult<DbTableData> {
    let exists: i64 = conn.query_row(
        "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?1 AND name NOT LIKE 'sqlite_%'",
        params![table_name],
        |row| row.get(0),
    )?;
    if exists == 0 {
        return Err(AppError::Validation("表不存在。".to_string()));
    }

    let quoted = quote_identifier(table_name);
    let mut column_stmt = conn.prepare(&format!("PRAGMA table_info({})", quoted))?;
    let columns = column_stmt
        .query_map([], |row| row.get::<_, String>(1))?
        .collect::<Result<Vec<_>, _>>()?;

    let safe_page_size = if matches!(page_size, 20 | 50 | 100) {
        page_size
    } else {
        20
    };
    let total_rows: i64 =
        conn.query_row(&format!("SELECT COUNT(*) FROM {}", quoted), [], |row| {
            row.get(0)
        })?;
    let total_pages = (total_rows + safe_page_size - 1)
        .div_euclid(safe_page_size)
        .max(1);
    let safe_page = page.max(1).min(total_pages);
    let offset = (safe_page - 1) * safe_page_size;
    let mut data_stmt = conn.prepare(&format!("SELECT * FROM {} LIMIT ?1 OFFSET ?2", quoted))?;
    let column_count = data_stmt.column_count();
    let rows = data_stmt
        .query_map(params![safe_page_size, offset], |row| {
            let mut values = Vec::with_capacity(column_count);
            for index in 0..column_count {
                values.push(sql_value_to_string(row.get_ref(index)?));
            }
            Ok(values)
        })?
        .collect::<Result<Vec<_>, _>>()?;

    Ok(DbTableData {
        name: table_name.to_string(),
        columns,
        rows,
        total_rows,
        page: safe_page,
        page_size: safe_page_size,
        total_pages,
    })
}

fn sql_value_to_string(value: ValueRef<'_>) -> Option<String> {
    match value {
        ValueRef::Null => None,
        ValueRef::Integer(value) => Some(value.to_string()),
        ValueRef::Real(value) => Some(value.to_string()),
        ValueRef::Text(value) => Some(String::from_utf8_lossy(value).to_string()),
        ValueRef::Blob(value) => Some(format!("<{} bytes>", value.len())),
    }
}

fn validate_food(input: &NewFood) -> AppResult<()> {
    validate_food_values(
        &input.name,
        &input.conversion_category,
        input.protein_per_100g,
        input.carbs_per_100g,
        input.fat_per_100g,
        input.calories_per_100g,
    )
}

fn validate_food_values(
    name: &str,
    conversion_category: &str,
    protein_per_100g: f64,
    carbs_per_100g: f64,
    fat_per_100g: f64,
    calories_per_100g: f64,
) -> AppResult<()> {
    if name.trim().is_empty() {
        return Err(AppError::Validation("食物名称不能为空。".to_string()));
    }
    if !matches!(
        conversion_category,
        "carbs" | "protein" | "fat" | "fiber_vitamin"
    ) {
        return Err(AppError::Validation(
            "食物分类只能是碳水、蛋白质、脂肪或纤维素&维生素。".to_string(),
        ));
    }
    if [
        protein_per_100g,
        carbs_per_100g,
        fat_per_100g,
        calories_per_100g,
    ]
    .iter()
    .any(|value| !value.is_finite() || *value < 0.0 || *value > 10000.0)
    {
        return Err(AppError::Validation(
            "营养数据必须在0到10000之间。".to_string(),
        ));
    }
    Ok(())
}

fn gap_enabled_for_category(conversion_category: &str, requested: bool) -> bool {
    matches!(conversion_category, "carbs" | "protein" | "fat") && requested
}

fn validate_target(input: &TargetInput) -> AppResult<()> {
    if input.weight_kg < 0.0 || input.weight_kg > 10000.0 {
        return Err(AppError::Validation("体重必须在0到10000之间。".to_string()));
    }
    if [input.protein_ratio, input.carbs_ratio, input.fat_ratio]
        .iter()
        .any(|value| !value.is_finite() || *value < 0.0 || *value > 10000.0)
    {
        return Err(AppError::Validation(
            "目标比例必须在0到10000之间。".to_string(),
        ));
    }
    Ok(())
}

fn read_target(conn: &Connection) -> AppResult<MacroTarget> {
    let (week_start, week_end) = current_week_bounds();
    let used = target_changes_this_week(conn, &week_start, &week_end)?;
    conn.query_row(
        "SELECT id, weight_kg, protein_ratio, carbs_ratio, fat_ratio, updated_at FROM macro_targets WHERE id = 1",
        [],
        |row| {
            let weight_kg: f64 = row.get(1)?;
            let protein_ratio: f64 = row.get(2)?;
            let carbs_ratio: f64 = row.get(3)?;
            let fat_ratio: f64 = row.get(4)?;
            Ok(MacroTarget {
                id: row.get(0)?,
                weight_kg,
                protein_ratio,
                carbs_ratio,
                fat_ratio,
                protein_target: weight_kg * protein_ratio,
                carbs_target: weight_kg * carbs_ratio,
                fat_target: weight_kg * fat_ratio,
                weekly_target_change_used: used,
                weekly_target_change_remaining: (3 - used).max(0),
                week_start: week_start.clone(),
                week_end: week_end.clone(),
                updated_at: row.get(5)?,
            })
        },
    )
    .map_err(AppError::from)
}

fn target_changed(existing: &MacroTarget, input: &TargetInput) -> bool {
    (existing.weight_kg - input.weight_kg).abs() > 0.001
        || (existing.protein_ratio - input.protein_ratio).abs() > 0.001
        || (existing.carbs_ratio - input.carbs_ratio).abs() > 0.001
        || (existing.fat_ratio - input.fat_ratio).abs() > 0.001
}

fn target_changes_this_week(conn: &Connection, week_start: &str, week_end: &str) -> AppResult<i64> {
    conn.query_row(
        "SELECT COUNT(*) FROM target_change_logs WHERE recorded_at >= ?1 AND recorded_at < ?2",
        params![week_start, week_end],
        |row| row.get(0),
    )
    .map_err(AppError::from)
}

fn get_food_by_id(conn: &Connection, id: i64) -> AppResult<Food> {
    conn.query_row(
        "SELECT id, name, conversion_category, gap_conversion_enabled, source, preset_key, protein_per_100g, carbs_per_100g, fat_per_100g, calories_per_100g, created_at, updated_at
         FROM foods WHERE id = ?1",
        params![id],
        |row| {
            Ok(Food {
                id: row.get(0)?,
                name: row.get(1)?,
                conversion_category: row.get(2)?,
                gap_conversion_enabled: row.get(3)?,
                source: row.get(4)?,
                preset_key: row.get(5)?,
                protein_per_100g: row.get(6)?,
                carbs_per_100g: row.get(7)?,
                fat_per_100g: row.get(8)?,
                calories_per_100g: row.get(9)?,
                created_at: row.get(10)?,
                updated_at: row.get(11)?,
            })
        },
    )
    .map_err(AppError::from)
}

fn ensure_default_meals(conn: &Connection, date: &str) -> AppResult<()> {
    let meal_count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM meals WHERE date = ?1",
        params![date],
        |row| row.get(0),
    )?;
    if meal_count > 0 {
        return Ok(());
    }
    for name in DEFAULT_MEALS {
        conn.execute(
            "INSERT INTO meals (date, name, confirmed, created_at) VALUES (?1, ?2, 0, ?3)",
            params![date, name, now_string()],
        )?;
    }
    Ok(())
}

fn list_meals_by_date(conn: &Connection, date: &str) -> AppResult<Vec<Meal>> {
    let mut meal_stmt = conn.prepare(
        "SELECT id, date, name, confirmed, confirmed_at, created_at
         FROM meals WHERE date = ?1 ORDER BY id",
    )?;
    let mut meals = meal_stmt
        .query_map(params![date], |row| {
            Ok(Meal {
                id: row.get(0)?,
                date: row.get(1)?,
                name: row.get(2)?,
                confirmed: row.get::<_, i32>(3)? == 1,
                confirmed_at: row.get(4)?,
                created_at: row.get(5)?,
                items: Vec::new(),
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    for meal in &mut meals {
        meal.items = list_items_for_meal(conn, meal.id)?;
    }
    Ok(meals)
}

fn list_items_for_meal(conn: &Connection, meal_id: i64) -> AppResult<Vec<MealItem>> {
    let mut stmt = conn.prepare(
        "SELECT mi.id, mi.meal_id, mi.food_id, f.name, mi.grams, mi.protein, mi.carbs, mi.fat,
                mi.calories, mi.confirmed, mi.created_at
         FROM meal_items mi
         JOIN foods f ON f.id = mi.food_id
         WHERE mi.meal_id = ?1
         ORDER BY mi.id",
    )?;
    let items = stmt
        .query_map(params![meal_id], |row| {
            Ok(MealItem {
                id: row.get(0)?,
                meal_id: row.get(1)?,
                food_id: row.get(2)?,
                food_name: row.get(3)?,
                grams: row.get(4)?,
                protein: row.get(5)?,
                carbs: row.get(6)?,
                fat: row.get(7)?,
                calories: row.get(8)?,
                confirmed: row.get::<_, i32>(9)? == 1,
                created_at: row.get(10)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(items)
}

fn read_consumed_totals(conn: &Connection, date: &str) -> AppResult<MacroTotals> {
    conn.query_row(
        "SELECT COALESCE(SUM(mi.protein), 0), COALESCE(SUM(mi.carbs), 0),
                COALESCE(SUM(mi.fat), 0), COALESCE(SUM(mi.calories), 0)
         FROM meal_items mi
         JOIN meals m ON m.id = mi.meal_id
         WHERE m.date = ?1 AND mi.confirmed = 1",
        params![date],
        |row| {
            Ok(MacroTotals {
                protein: row.get(0)?,
                carbs: row.get(1)?,
                fat: row.get(2)?,
                calories: row.get(3)?,
            })
        },
    )
    .map_err(AppError::from)
}

fn build_conversions(
    conn: &Connection,
    category: &str,
    remaining: f64,
    nutrient: &str,
) -> AppResult<Vec<ConversionResult>> {
    let mut stmt = conn.prepare(
        "SELECT id, name, conversion_category, gap_conversion_enabled, source, preset_key, protein_per_100g, carbs_per_100g, fat_per_100g, calories_per_100g, created_at, updated_at
         FROM foods
         WHERE deleted_at IS NULL AND conversion_category = ?1 AND gap_conversion_enabled = 1
         ORDER BY updated_at DESC, id DESC",
    )?;
    let foods = stmt
        .query_map(params![category], |row| {
            Ok(Food {
                id: row.get(0)?,
                name: row.get(1)?,
                conversion_category: row.get(2)?,
                gap_conversion_enabled: row.get(3)?,
                source: row.get(4)?,
                preset_key: row.get(5)?,
                protein_per_100g: row.get(6)?,
                carbs_per_100g: row.get(7)?,
                fat_per_100g: row.get(8)?,
                calories_per_100g: row.get(9)?,
                created_at: row.get(10)?,
                updated_at: row.get(11)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    foods
        .into_iter()
        .map(|food| {
            let per_100g = match nutrient {
                "protein" => food.protein_per_100g,
                "carbs" => food.carbs_per_100g,
                "fat" => food.fat_per_100g,
                _ => 0.0,
            };
            if per_100g <= 0.0 || remaining <= 0.0 {
                return Ok(ConversionResult {
                    food_name: food.name,
                    grams: Some(0.0),
                    calories: Some(0.0),
                    missing: false,
                });
            }
            let grams = remaining / per_100g * 100.0;
            Ok(ConversionResult {
                food_name: food.name,
                grams: Some(grams),
                calories: Some(grams / 100.0 * food.calories_per_100g),
                missing: false,
            })
        })
        .collect()
}

fn today_string() -> String {
    Local::now().date_naive().format("%Y-%m-%d").to_string()
}

fn now_string() -> String {
    Local::now().format("%Y-%m-%d %H:%M:%S").to_string()
}

fn current_week_bounds() -> (String, String) {
    let today = Local::now().date_naive();
    let days_from_monday = today.weekday().num_days_from_monday() as i64;
    let start: NaiveDate = today - chrono::Duration::days(days_from_monday);
    let end = start + chrono::Duration::days(7);
    (
        NaiveDateTime::new(start, chrono::NaiveTime::MIN)
            .format("%Y-%m-%d %H:%M:%S")
            .to_string(),
        NaiveDateTime::new(end, chrono::NaiveTime::MIN)
            .format("%Y-%m-%d %H:%M:%S")
            .to_string(),
    )
}

fn quote_identifier(identifier: &str) -> String {
    format!("\"{}\"", identifier.replace('"', "\"\""))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup_conn() -> Connection {
        let conn = setup_conn_with_presets();
        conn.execute("DELETE FROM foods", []).unwrap();
        conn.execute("DELETE FROM sqlite_sequence WHERE name = 'foods'", [])
            .unwrap();
        conn
    }

    fn setup_conn_with_presets() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        init_db(&conn).unwrap();
        conn
    }

    fn insert_food(conn: &Connection, name: &str) -> i64 {
        conn.execute(
            "INSERT INTO foods
             (name, conversion_category, protein_per_100g, carbs_per_100g, fat_per_100g, calories_per_100g, created_at, updated_at, deleted_at)
             VALUES (?1, 'protein', 10, 20, 5, 165, ?2, ?2, NULL)",
            params![name, now_string()],
        )
        .unwrap();
        conn.last_insert_rowid()
    }

    fn insert_meal(conn: &Connection) -> i64 {
        insert_meal_on_date(conn, &today_string())
    }

    fn insert_meal_on_date(conn: &Connection, date: &str) -> i64 {
        conn.execute(
            "INSERT INTO meals (date, name, confirmed, created_at) VALUES (?1, '第一餐', 0, ?2)",
            params![date, now_string()],
        )
        .unwrap();
        conn.last_insert_rowid()
    }

    #[test]
    fn default_meals_are_two_and_meal_name_can_be_updated() {
        let conn = setup_conn();
        ensure_default_meals(&conn, "2026-05-20").unwrap();

        let meals = list_meals_by_date(&conn, "2026-05-20").unwrap();
        let names = meals
            .iter()
            .map(|meal| meal.name.as_str())
            .collect::<Vec<_>>();
        assert_eq!(names, vec!["第一餐", "第二餐"]);

        rename_meal_conn(&conn, meals[0].id, "训练后加餐").unwrap();
        let renamed = list_meals_by_date(&conn, "2026-05-20").unwrap();
        assert_eq!(renamed[0].name, "训练后加餐");
    }

    #[test]
    fn legacy_negative_snack_meal_names_are_migrated() {
        let conn = setup_conn();
        conn.execute(
            "INSERT INTO meals (date, name, confirmed, created_at) VALUES
             ('2026-05-20', '加餐 -1', 0, ?1),
             ('2026-05-20', '加餐 0', 0, ?1),
             ('2026-05-20', '加餐 1', 0, ?1)",
            params![now_string()],
        )
        .unwrap();

        migrate_legacy_snack_meal_names(&conn).unwrap();
        let names = list_meals_by_date(&conn, "2026-05-20")
            .unwrap()
            .into_iter()
            .map(|meal| meal.name)
            .collect::<Vec<_>>();

        assert_eq!(names, vec!["偷偷小吃一顿", "偷偷小吃两顿", "偷偷小吃三顿"]);
    }

    #[test]
    fn upsert_existing_meal_item_updates_confirmed_row() {
        let conn = setup_conn();
        let food_id = insert_food(&conn, "测试鸡肉");
        let meal_id = insert_meal(&conn);
        let date = today_string();

        upsert_meal_item_conn(
            &conn,
            &UpsertMealItemInput {
                id: None,
                meal_id,
                food_id,
                grams: 100.0,
                confirmed: true,
            },
            &date,
        )
        .unwrap();
        let item_id: i64 = conn
            .query_row(
                "SELECT id FROM meal_items WHERE meal_id = ?1",
                params![meal_id],
                |row| row.get(0),
            )
            .unwrap();

        let meals = upsert_meal_item_conn(
            &conn,
            &UpsertMealItemInput {
                id: Some(item_id),
                meal_id,
                food_id,
                grams: 150.0,
                confirmed: true,
            },
            &date,
        )
        .unwrap();

        let item = &meals[0].items[0];
        assert_eq!(item.id, item_id);
        assert_eq!(item.grams, 150.0);
        assert_eq!(item.protein, 15.0);
        assert_eq!(item.carbs, 30.0);
        assert_eq!(item.fat, 7.5);
        assert_eq!(item.calories, 247.5);
        assert!(item.confirmed);
        assert!(meals[0].confirmed);
        assert!(meals[0].confirmed_at.is_some());
    }

    #[test]
    fn delete_helpers_remove_meal_items_meals_and_hide_foods() {
        let conn = setup_conn();
        let food_id = insert_food(&conn, "测试米饭");
        let meal_id = insert_meal(&conn);
        let date = today_string();

        upsert_meal_item_conn(
            &conn,
            &UpsertMealItemInput {
                id: None,
                meal_id,
                food_id,
                grams: 80.0,
                confirmed: true,
            },
            &date,
        )
        .unwrap();
        let item_id: i64 = conn
            .query_row(
                "SELECT id FROM meal_items WHERE meal_id = ?1",
                params![meal_id],
                |row| row.get(0),
            )
            .unwrap();

        delete_meal_item_conn(&conn, item_id).unwrap();
        let item_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM meal_items WHERE id = ?1",
                params![item_id],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(item_count, 0);

        delete_meal_conn(&conn, meal_id).unwrap();
        let meal_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM meals WHERE id = ?1",
                params![meal_id],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(meal_count, 0);

        delete_food_conn(&conn, food_id).unwrap();
        assert!(list_foods_conn(&conn)
            .unwrap()
            .iter()
            .all(|food| food.id != food_id));
        let deleted_at: Option<String> = conn
            .query_row(
                "SELECT deleted_at FROM foods WHERE id = ?1",
                params![food_id],
                |row| row.get(0),
            )
            .unwrap();
        assert!(deleted_at.is_some());
    }

    #[test]
    fn missing_update_or_delete_returns_error_instead_of_silent_success() {
        let conn = setup_conn();
        let food_id = insert_food(&conn, "测试牛肉");
        let meal_id = insert_meal(&conn);
        let err = upsert_meal_item_conn(
            &conn,
            &UpsertMealItemInput {
                id: Some(9999),
                meal_id,
                food_id,
                grams: 100.0,
                confirmed: true,
            },
            &today_string(),
        )
        .unwrap_err()
        .to_string();
        assert!(err.contains("食物不存在") || err.contains("食物记录不存在"));

        assert!(delete_meal_item_conn(&conn, 9999).is_err());
        assert!(delete_meal_conn(&conn, 9999).is_err());
        assert!(delete_food_conn(&conn, 9999).is_err());
    }

    #[test]
    fn table_data_is_paginated_with_total_counts() {
        let conn = setup_conn();
        for index in 0..25 {
            insert_food(&conn, &format!("测试食物{}", index));
        }

        let page = read_table_data(&conn, "foods", 2, 20).unwrap();

        assert_eq!(page.total_rows, 25);
        assert_eq!(page.page, 2);
        assert_eq!(page.page_size, 20);
        assert_eq!(page.total_pages, 2);
        assert_eq!(page.rows.len(), 5);
    }

    #[test]
    fn history_query_returns_only_requested_date_window() {
        let conn = setup_conn();
        insert_meal_on_date(&conn, "2026-05-17");
        insert_meal_on_date(&conn, "2026-05-18");
        insert_meal_on_date(&conn, "2026-05-24");
        insert_meal_on_date(&conn, "2026-05-25");

        let days = list_history_conn(&conn, "2026-05-18", "2026-05-24").unwrap();
        let dates = days.into_iter().map(|day| day.date).collect::<Vec<_>>();

        assert_eq!(
            dates,
            vec!["2026-05-24".to_string(), "2026-05-18".to_string()]
        );
    }

    #[test]
    fn delete_history_day_hard_deletes_meals_and_items_for_that_date() {
        let conn = setup_conn();
        let food_id = insert_food(&conn, "测试鸡胸肉");
        let removed_meal_id = insert_meal_on_date(&conn, "2026-05-20");
        let kept_meal_id = insert_meal_on_date(&conn, "2026-05-21");

        upsert_meal_item_conn(
            &conn,
            &UpsertMealItemInput {
                id: None,
                meal_id: removed_meal_id,
                food_id,
                grams: 100.0,
                confirmed: true,
            },
            "2026-05-20",
        )
        .unwrap();
        upsert_meal_item_conn(
            &conn,
            &UpsertMealItemInput {
                id: None,
                meal_id: kept_meal_id,
                food_id,
                grams: 120.0,
                confirmed: true,
            },
            "2026-05-21",
        )
        .unwrap();

        delete_history_day_conn(&conn, "2026-05-20").unwrap();

        let removed_meals: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM meals WHERE date = '2026-05-20'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        let removed_items: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM meal_items WHERE meal_id = ?1",
                params![removed_meal_id],
                |row| row.get(0),
            )
            .unwrap();
        let kept_meals: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM meals WHERE date = '2026-05-21'",
                [],
                |row| row.get(0),
            )
            .unwrap();

        assert_eq!(removed_meals, 0);
        assert_eq!(removed_items, 0);
        assert_eq!(kept_meals, 1);
    }

    #[test]
    fn foods_are_returned_by_latest_input_or_update_time() {
        let conn = setup_conn();
        conn.execute(
            "INSERT INTO foods
             (name, conversion_category, protein_per_100g, carbs_per_100g, fat_per_100g, calories_per_100g, created_at, updated_at, deleted_at)
             VALUES
             ('旧食物', 'protein', 10, 1, 1, 100, '2026-05-20 08:00:00', '2026-05-20 08:00:00', NULL),
             ('新食物', 'protein', 20, 2, 2, 200, '2026-05-20 08:10:00', '2026-05-20 08:20:00', NULL)",
            [],
        )
        .unwrap();

        let foods = list_foods_conn(&conn).unwrap();

        assert_eq!(foods[0].name, "新食物");
        assert_eq!(foods[1].name, "旧食物");
    }

    #[test]
    fn update_food_supports_renaming_without_changing_identity() {
        let conn = setup_conn();
        let food_id = insert_food(&conn, "旧鸡肉");

        let updated = update_food_conn(
            &conn,
            &UpdateFoodInput {
                id: food_id,
                name: "鸡胸肉".to_string(),
                conversion_category: "protein".to_string(),
                gap_conversion_enabled: true,
                protein_per_100g: 23.0,
                carbs_per_100g: 0.0,
                fat_per_100g: 2.0,
                calories_per_100g: 110.0,
            },
        )
        .unwrap();

        assert_eq!(updated.id, food_id);
        assert_eq!(updated.name, "鸡胸肉");
        assert_eq!(updated.protein_per_100g, 23.0);
    }

    #[test]
    fn update_food_can_rename_to_a_soft_deleted_food_name() {
        let conn = setup_conn();
        let active_food_id = insert_food(&conn, "康比特蛋白粉");
        conn.execute(
            "INSERT INTO foods
             (name, conversion_category, protein_per_100g, carbs_per_100g, fat_per_100g, calories_per_100g, created_at, updated_at, deleted_at)
             VALUES ('蛋白粉', 'protein', 80, 6, 4, 380, ?1, ?1, ?2)",
            params![now_string(), "2026-05-20 10:21:19"],
        )
        .unwrap();

        let updated = update_food_conn(
            &conn,
            &UpdateFoodInput {
                id: active_food_id,
                name: "蛋白粉".to_string(),
                conversion_category: "protein".to_string(),
                gap_conversion_enabled: true,
                protein_per_100g: 75.0,
                carbs_per_100g: 8.0,
                fat_per_100g: 5.0,
                calories_per_100g: 390.0,
            },
        )
        .unwrap();

        assert_eq!(updated.name, "蛋白粉");
        let active_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM foods WHERE name = '蛋白粉' AND deleted_at IS NULL",
                [],
                |row| row.get(0),
            )
            .unwrap();
        let total_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM foods WHERE name = '蛋白粉'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(active_count, 1);
        assert_eq!(total_count, 2);
    }

    #[test]
    fn init_db_seeds_preset_foods_without_user_records() {
        let conn = setup_conn_with_presets();

        let preset_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM foods WHERE source = 'preset'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        let custom_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM foods WHERE source = 'custom'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        let meal_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM meals", [], |row| row.get(0))
            .unwrap();
        let item_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM meal_items", [], |row| row.get(0))
            .unwrap();
        let weight_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM weight_logs", [], |row| row.get(0))
            .unwrap();

        assert!(preset_count >= 20);
        assert_eq!(custom_count, 0);
        assert_eq!(meal_count, 0);
        assert_eq!(item_count, 0);
        assert_eq!(weight_count, 0);
    }

    #[test]
    fn preset_seed_only_adds_missing_foods_without_overwriting_existing_rows() {
        let conn = setup_conn();
        conn.execute(
            "INSERT INTO foods
             (name, conversion_category, source, preset_key, protein_per_100g, carbs_per_100g, fat_per_100g, calories_per_100g, created_at, updated_at, deleted_at)
             VALUES ('自定义米饭', 'carbs', 'preset', 'cooked_rice', 99, 99, 99, 999, ?1, ?1, NULL)",
            params![now_string()],
        )
        .unwrap();

        seed_preset_foods(&conn).unwrap();
        let rice = conn
            .query_row(
                "SELECT name, protein_per_100g, calories_per_100g FROM foods WHERE preset_key = 'cooked_rice'",
                [],
                |row| Ok((row.get::<_, String>(0)?, row.get::<_, f64>(1)?, row.get::<_, f64>(2)?)),
            )
            .unwrap();
        let preset_key_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM foods WHERE preset_key = 'cooked_rice'",
                [],
                |row| row.get(0),
            )
            .unwrap();

        assert_eq!(rice, ("自定义米饭".to_string(), 99.0, 999.0));
        assert_eq!(preset_key_count, 1);
        assert!(
            conn.query_row(
                "SELECT COUNT(*) FROM foods WHERE preset_key = 'protein_powder'",
                [],
                |row| row.get::<_, i64>(0)
            )
            .unwrap()
                >= 1
        );
    }

    #[test]
    fn disabled_gap_foods_are_valid_but_excluded_from_gap_conversions() {
        let conn = setup_conn();
        conn.execute(
            "INSERT INTO foods
             (name, conversion_category, gap_conversion_enabled, protein_per_100g, carbs_per_100g, fat_per_100g, calories_per_100g, created_at, updated_at, deleted_at)
             VALUES
             ('普通调味料', 'fiber_vitamin', 0, 1, 80, 1, 330, '2026-05-20 08:00:00', '2026-05-20 08:00:00', NULL),
             ('不参与缺口的麦片', 'carbs', 0, 10, 60, 2, 330, '2026-05-20 08:05:00', '2026-05-20 08:05:00', NULL),
             ('米饭', 'carbs', 1, 3, 26, 1, 116, '2026-05-20 08:10:00', '2026-05-20 08:10:00', NULL)",
            [],
        )
        .unwrap();

        validate_food_values("菠菜", "fiber_vitamin", 0.0, 3.0, 0.0, 23.0).unwrap();
        let conversions = build_conversions(&conn, "carbs", 100.0, "carbs").unwrap();

        assert_eq!(conversions.len(), 1);
        assert_eq!(conversions[0].food_name, "米饭");
    }

    #[test]
    fn target_change_limit_counts_any_target_field_but_weight_log_only_for_weight() {
        let conn = setup_conn();

        update_target_conn(
            &conn,
            &TargetInput {
                weight_kg: 70.0,
                protein_ratio: 1.7,
                carbs_ratio: 3.0,
                fat_ratio: 0.8,
            },
        )
        .unwrap();
        let weight_logs_after_ratio_change: i64 = conn
            .query_row("SELECT COUNT(*) FROM weight_logs", [], |row| row.get(0))
            .unwrap();
        assert_eq!(weight_logs_after_ratio_change, 0);

        update_target_conn(
            &conn,
            &TargetInput {
                weight_kg: 71.0,
                protein_ratio: 1.7,
                carbs_ratio: 3.0,
                fat_ratio: 0.8,
            },
        )
        .unwrap();
        let weight_logs_after_weight_change: i64 = conn
            .query_row("SELECT COUNT(*) FROM weight_logs", [], |row| row.get(0))
            .unwrap();
        assert_eq!(weight_logs_after_weight_change, 1);

        update_target_conn(
            &conn,
            &TargetInput {
                weight_kg: 71.0,
                protein_ratio: 1.7,
                carbs_ratio: 3.1,
                fat_ratio: 0.8,
            },
        )
        .unwrap();
        let target = read_target(&conn).unwrap();
        assert_eq!(target.weekly_target_change_used, 3);
        assert_eq!(target.weekly_target_change_remaining, 0);

        let repeated_same = update_target_conn(
            &conn,
            &TargetInput {
                weight_kg: 71.0,
                protein_ratio: 1.7,
                carbs_ratio: 3.1,
                fat_ratio: 0.8,
            },
        )
        .unwrap();
        assert_eq!(repeated_same.weekly_target_change_used, 3);

        let fourth_change = update_target_conn(
            &conn,
            &TargetInput {
                weight_kg: 71.0,
                protein_ratio: 1.7,
                carbs_ratio: 3.1,
                fat_ratio: 0.9,
            },
        );
        assert!(fourth_change.is_err());
    }
}
