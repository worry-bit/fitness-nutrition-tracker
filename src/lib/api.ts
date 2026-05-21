import { invoke } from "@tauri-apps/api/core";
import defaultFoods from "../../src-tauri/default_foods.json";
import { commandArgs } from "./commandArgs";
import type {
  Food,
  DbTableData,
  DbTableInfo,
  HistoryDay,
  MacroTarget,
  Meal,
  NewFood,
  Summary,
  TargetInput,
  UpdateFoodInput,
  UpsertMealItemInput
} from "./types";

const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

type DbShape = {
  foods: Food[];
  target: Omit<
    MacroTarget,
    | "protein_target"
    | "carbs_target"
    | "fat_target"
    | "weekly_target_change_used"
    | "weekly_target_change_remaining"
    | "week_start"
    | "week_end"
  >;
  weightLogs: { weight_kg: number; recorded_at: string }[];
  targetChangeLogs: Array<{
    weight_kg: number;
    protein_ratio: number;
    carbs_ratio: number;
    fat_ratio: number;
    recorded_at: string;
  }>;
  meals: Meal[];
  nextFoodId: number;
  nextMealId: number;
  nextItemId: number;
};

type PresetFoodSeed = {
  preset_key: string;
  name: string;
  conversion_category: Food["conversion_category"];
  gap_conversion_enabled: boolean;
  protein_per_100g: number;
  carbs_per_100g: number;
  fat_per_100g: number;
  calories_per_100g: number;
};

const presetFoodSeeds = defaultFoods as PresetFoodSeed[];

const DEFAULT_DB: DbShape = {
  foods: buildDefaultPresetFoods(),
  target: {
    id: 1,
    weight_kg: 70,
    protein_ratio: 1.6,
    carbs_ratio: 3,
    fat_ratio: 0.8,
    updated_at: nowString()
  },
  weightLogs: [],
  targetChangeLogs: [],
  meals: [],
  nextFoodId: presetFoodSeeds.length + 1,
  nextMealId: 1,
  nextItemId: 1
};

const STORAGE_KEY = "fitness-nutrition-tracker-dev-db";
const defaultMeals = ["第一餐", "第二餐"];
async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (isTauri) {
    return invoke<T>(command, args);
  }
  return mockInvoke<T>(command, args ?? {});
}

export const api = {
  listFoods: () => call<Food[]>("list_foods"),
  createFood: (input: NewFood) => call<Food>("create_food", { input }),
  updateFood: (input: UpdateFoodInput) => call<Food>("update_food", { input }),
  deleteFood: (foodId: number) => call<Food[]>("delete_food", commandArgs.deleteFood(foodId)),
  getTarget: () => call<MacroTarget>("get_target"),
  updateTarget: (input: TargetInput) => call<MacroTarget>("update_target", { input }),
  getTodayMeals: () => call<Meal[]>("get_today_meals"),
  addMeal: (name: string) => call<Meal[]>("add_meal", { name }),
  renameMeal: (mealId: number, name: string) => call<Meal[]>("rename_meal", commandArgs.renameMeal(mealId, name)),
  deleteMeal: (mealId: number) => call<Meal[]>("delete_meal", commandArgs.deleteMeal(mealId)),
  upsertMealItem: (input: UpsertMealItemInput) =>
    call<Meal[]>("upsert_meal_item", { input }),
  deleteMealItem: (itemId: number) => call<Meal[]>("delete_meal_item", commandArgs.deleteMealItem(itemId)),
  confirmMeal: (mealId: number) => call<Meal[]>("confirm_meal", { mealId }),
  clearTodayIntake: () => call<Meal[]>("clear_today_intake"),
  getTodaySummary: () => call<Summary>("get_today_summary"),
  listHistory: (startDate: string, endDate: string) =>
    call<HistoryDay[]>("list_history", commandArgs.listHistory(startDate, endDate)),
  deleteHistoryDay: (date: string) => call<HistoryDay[]>("delete_history_day", commandArgs.deleteHistoryDay(date)),
  getDatabaseInfo: () => call<DbTableInfo[]>("get_database_info"),
  getTableData: (tableName: string, page = 1, pageSize = 20) =>
    call<DbTableData>("get_table_data", commandArgs.getTableData(tableName, page, pageSize))
};

async function mockInvoke<T>(command: string, args: Record<string, unknown>): Promise<T> {
  const db = readDb();
  ensureDefaultMeals(db);
  let result: unknown;

  if (command === "list_foods") {
    result = [...db.foods].sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.id - a.id);
  }
  if (command === "create_food") {
    const input = args.input as NewFood;
    if (!input.name.trim()) throw new Error("食物名称不能为空。");
    if (db.foods.some((food) => food.name === input.name.trim())) {
      throw new Error("食物名称已经存在。");
    }
    const food: Food = {
      ...input,
      id: db.nextFoodId++,
      name: input.name.trim(),
      gap_conversion_enabled: input.conversion_category === "fiber_vitamin" ? false : input.gap_conversion_enabled,
      source: "custom",
      preset_key: null,
      created_at: nowString(),
      updated_at: nowString()
    };
    db.foods.push(food);
    result = food;
  }
  if (command === "update_food") {
    const input = args.input as UpdateFoodInput;
    const index = db.foods.findIndex((food) => food.id === input.id);
    if (index < 0) throw new Error("食物不存在。");
    db.foods[index] = {
      ...db.foods[index],
      ...input,
      name: input.name.trim(),
      gap_conversion_enabled: input.conversion_category === "fiber_vitamin" ? false : input.gap_conversion_enabled,
      updated_at: nowString()
    };
    result = db.foods[index];
  }
  if (command === "delete_food") {
    const foodId = Number(args.foodId);
    db.foods = db.foods.filter((food) => food.id !== foodId);
    result = [...db.foods].sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.id - a.id);
  }
  if (command === "get_target") result = withComputedTarget(db.target, db.targetChangeLogs);
  if (command === "update_target") {
    const input = args.input as TargetInput;
    if (input.weight_kg <= 0) throw new Error("体重必须大于0。");
    const changed = targetChanged(db.target, input);
    if (changed && logsThisWeek(db.targetChangeLogs).length >= 3) {
      throw new Error("本周修改次数已经用完请下周一0点之后再修改。");
    }
    if (changed) {
      const recordedAt = nowString();
      db.targetChangeLogs.push({ ...input, recorded_at: recordedAt });
      if (Math.abs(db.target.weight_kg - input.weight_kg) > 0.001) {
        db.weightLogs.push({ weight_kg: input.weight_kg, recorded_at: recordedAt });
      }
      db.target = { id: 1, ...input, updated_at: recordedAt };
    }
    result = withComputedTarget(db.target, db.targetChangeLogs);
  }
  if (command === "get_today_meals") result = db.meals.filter((meal) => meal.date === today());
  if (command === "add_meal") {
    const name = String(args.name ?? "").trim();
    if (!name) throw new Error("餐次名称不能为空。");
    db.meals.push(newMeal(db, name));
    result = db.meals.filter((meal) => meal.date === today());
  }
  if (command === "rename_meal") {
    const mealId = Number(args.mealId);
    const name = String(args.name ?? "").trim();
    if (!name) throw new Error("餐次名称不能为空。");
    const meal = db.meals.find((item) => item.id === mealId);
    if (!meal) throw new Error("餐次不存在。");
    meal.name = name;
    result = db.meals.filter((mealItem) => mealItem.date === today());
  }
  if (command === "delete_meal") {
    const mealId = Number(args.mealId);
    db.meals = db.meals.filter((meal) => meal.id !== mealId);
    result = db.meals.filter((meal) => meal.date === today());
  }
  if (command === "upsert_meal_item") {
    const input = args.input as UpsertMealItemInput;
    const food = db.foods.find((item) => item.id === input.food_id);
    if (!food) throw new Error("食物不存在。");
    if (input.grams <= 0) throw new Error("克数必须大于0。");
    const computed = computeFood(food, input.grams);
    const meal = db.meals.find((item) => item.id === input.meal_id);
    if (!meal) throw new Error("餐次不存在。");
    if (input.id) {
      const index = meal.items.findIndex((item) => item.id === input.id);
      if (index >= 0) {
        meal.items[index] = { ...meal.items[index], ...computed, confirmed: input.confirmed };
      }
    } else {
        meal.items.push({
          id: db.nextItemId++,
          meal_id: input.meal_id,
          ...computed,
          confirmed: input.confirmed,
          created_at: nowString()
        });
    }
    if (input.confirmed) {
      meal.confirmed = true;
      meal.confirmed_at = nowString();
    }
    result = db.meals.filter((item) => item.date === today());
  }
  if (command === "delete_meal_item") {
    const itemId = Number(args.itemId);
    db.meals = db.meals.map((meal) => ({
      ...meal,
      items: meal.items.filter((item) => item.id !== itemId)
    }));
    result = db.meals.filter((meal) => meal.date === today());
  }
  if (command === "confirm_meal") {
    const meal = db.meals.find((item) => item.id === args.mealId);
    if (meal) {
      meal.confirmed = true;
      meal.confirmed_at = nowString();
    }
    result = db.meals.filter((item) => item.date === today());
  }
  if (command === "clear_today_intake") {
    db.meals = db.meals.filter((meal) => meal.date !== today());
    ensureDefaultMeals(db);
    result = db.meals.filter((meal) => meal.date === today());
  }
  if (command === "get_today_summary") result = buildSummary(db);
  if (command === "list_history") result = buildHistory(db, String(args.startDate), String(args.endDate));
  if (command === "delete_history_day") {
    db.meals = db.meals.filter((meal) => meal.date !== String(args.date));
    result = buildHistory(db, String(args.startDate ?? args.date), String(args.endDate ?? args.date));
  }
  if (command === "get_database_info") result = buildDatabaseInfo(db);
  if (command === "get_table_data") {
    result = buildTableData(db, String(args.tableName), Number(args.page), Number(args.pageSize));
  }

  writeDb(db);
  return result as T;
}

function readDb(): DbShape {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return structuredClone(DEFAULT_DB);
  const db = { ...structuredClone(DEFAULT_DB), ...JSON.parse(raw) } as DbShape;
  db.targetChangeLogs = db.targetChangeLogs ?? [];
  db.foods = db.foods.map((food) => {
    const rawCategory = (food as unknown as { conversion_category?: string }).conversion_category;
    const normalizedCategory = normalizeFoodCategory(rawCategory);
    return {
      ...food,
      conversion_category: normalizedCategory,
      gap_conversion_enabled:
        normalizedCategory === "fiber_vitamin"
          ? false
          : food.gap_conversion_enabled ?? rawCategory !== "none",
      source: food.source ?? "custom",
      preset_key: food.preset_key ?? null,
      updated_at: food.updated_at ?? food.created_at
    };
  });
  db.nextFoodId = Math.max(db.nextFoodId ?? 1, ...db.foods.map((food) => food.id + 1), 1);
  db.meals = db.meals.map((meal) => ({
    ...meal,
    name: normalizeMealName(meal.name)
  }));
  return db;
}

function writeDb(db: DbShape) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
}

function ensureDefaultMeals(db: DbShape) {
  if (db.meals.some((meal) => meal.date === today())) {
    return;
  }
  for (const name of defaultMeals) {
    db.meals.push(newMeal(db, name));
  }
}

function newMeal(db: DbShape, name: string): Meal {
  return {
    id: db.nextMealId++,
    date: today(),
    name,
    confirmed: false,
    confirmed_at: null,
    created_at: nowString(),
    items: []
  };
}

function withComputedTarget(target: DbShape["target"], targetChangeLogs: DbShape["targetChangeLogs"]): MacroTarget {
  const used = logsThisWeek(targetChangeLogs).length;
  const [weekStart, weekEnd] = weekBounds();
  return {
    ...target,
    protein_target: target.weight_kg * target.protein_ratio,
    carbs_target: target.weight_kg * target.carbs_ratio,
    fat_target: target.weight_kg * target.fat_ratio,
    weekly_target_change_used: used,
    weekly_target_change_remaining: Math.max(0, 3 - used),
    week_start: weekStart,
    week_end: weekEnd
  };
}

function computeFood(food: Food, grams: number) {
  return {
    food_id: food.id,
    food_name: food.name,
    grams,
    protein: (food.protein_per_100g * grams) / 100,
    carbs: (food.carbs_per_100g * grams) / 100,
    fat: (food.fat_per_100g * grams) / 100,
    calories: (food.calories_per_100g * grams) / 100
  };
}

function buildSummary(db: DbShape): Summary {
  const target = withComputedTarget(db.target, db.targetChangeLogs);
  const consumed = db.meals
    .filter((meal) => meal.date === today())
    .flatMap((meal) => meal.items)
    .filter((item) => item.confirmed)
    .reduce(
      (sum, item) => ({
        protein: sum.protein + item.protein,
        carbs: sum.carbs + item.carbs,
        fat: sum.fat + item.fat,
        calories: sum.calories + item.calories
      }),
      { protein: 0, carbs: 0, fat: 0, calories: 0 }
    );
  const remaining = {
    protein: Math.max(0, target.protein_target - consumed.protein),
    carbs: Math.max(0, target.carbs_target - consumed.carbs),
    fat: Math.max(0, target.fat_target - consumed.fat),
    calories: 0
  };
  return {
    date: today(),
    target,
    consumed,
    remaining,
    carb_conversions: convert(db.foods, "carbs", remaining.carbs, "carbs_per_100g"),
    protein_conversions: convert(db.foods, "protein", remaining.protein, "protein_per_100g"),
    fat_conversions: convert(db.foods, "fat", remaining.fat, "fat_per_100g")
  };
}

function buildHistory(db: DbShape, startDate: string, endDate: string): HistoryDay[] {
  const dates = [...new Set(db.meals.map((meal) => meal.date))]
    .filter((date) => date >= startDate && date <= endDate)
    .sort()
    .reverse();
  return dates.map((date) => {
    const meals = db.meals.filter((meal) => meal.date === date);
    const totals = meals
      .flatMap((meal) => meal.items)
      .filter((item) => item.confirmed)
      .reduce(
        (sum, item) => ({
          protein: sum.protein + item.protein,
          carbs: sum.carbs + item.carbs,
          fat: sum.fat + item.fat,
          calories: sum.calories + item.calories
        }),
        { protein: 0, carbs: 0, fat: 0, calories: 0 }
      );
    return { date, meal_count: meals.length, totals, meals };
  });
}

function buildDatabaseInfo(db: DbShape): DbTableInfo[] {
  return [
    {
      name: "foods",
      row_count: db.foods.length,
      columns: [
        col("id", "INTEGER", true, true),
        col("name", "TEXT", true, false),
        col("conversion_category", "TEXT", true, false),
        col("gap_conversion_enabled", "INTEGER", true, false),
        col("source", "TEXT", true, false),
        col("preset_key", "TEXT", false, false),
        col("protein_per_100g", "REAL", true, false),
        col("carbs_per_100g", "REAL", true, false),
        col("fat_per_100g", "REAL", true, false),
        col("calories_per_100g", "REAL", true, false),
        col("created_at", "TEXT", true, false),
        col("updated_at", "TEXT", true, false),
        col("deleted_at", "TEXT", false, false)
      ]
    },
    {
      name: "macro_targets",
      row_count: 1,
      columns: [
        col("id", "INTEGER", true, true),
        col("weight_kg", "REAL", true, false),
        col("protein_ratio", "REAL", true, false),
        col("carbs_ratio", "REAL", true, false),
        col("fat_ratio", "REAL", true, false),
        col("updated_at", "TEXT", true, false)
      ]
    },
    {
      name: "weight_logs",
      row_count: db.weightLogs.length,
      columns: [col("id", "INTEGER", true, true), col("weight_kg", "REAL", true, false), col("recorded_at", "TEXT", true, false)]
    },
    {
      name: "target_change_logs",
      row_count: db.targetChangeLogs.length,
      columns: [
        col("id", "INTEGER", true, true),
        col("weight_kg", "REAL", true, false),
        col("protein_ratio", "REAL", true, false),
        col("carbs_ratio", "REAL", true, false),
        col("fat_ratio", "REAL", true, false),
        col("recorded_at", "TEXT", true, false)
      ]
    },
    {
      name: "meals",
      row_count: db.meals.length,
      columns: [col("id", "INTEGER", true, true), col("date", "TEXT", true, false), col("name", "TEXT", true, false), col("confirmed", "INTEGER", true, false), col("confirmed_at", "TEXT", false, false), col("created_at", "TEXT", true, false)]
    },
    {
      name: "meal_items",
      row_count: db.meals.flatMap((meal) => meal.items).length,
      columns: [col("id", "INTEGER", true, true), col("meal_id", "INTEGER", true, false), col("food_id", "INTEGER", true, false), col("grams", "REAL", true, false), col("protein", "REAL", true, false), col("carbs", "REAL", true, false), col("fat", "REAL", true, false), col("calories", "REAL", true, false), col("confirmed", "INTEGER", true, false), col("created_at", "TEXT", true, false)]
    }
  ];
}

function buildTableData(db: DbShape, tableName: string, page: number, pageSize: number): DbTableData {
  const safePageSize = [20, 50, 100].includes(pageSize) ? pageSize : 20;
  const safePage = Math.max(1, Number.isFinite(page) ? page : 1);
  const tableData: Record<string, { columns: string[]; rows: Array<Array<string | null>> }> = {
    foods: {
      columns: ["id", "name", "conversion_category", "gap_conversion_enabled", "source", "preset_key", "protein_per_100g", "carbs_per_100g", "fat_per_100g", "calories_per_100g", "created_at", "updated_at"],
      rows: db.foods.map((food) => [
        String(food.id),
        food.name,
        food.conversion_category,
        String(food.gap_conversion_enabled),
        food.source,
        food.preset_key,
        String(food.protein_per_100g),
        String(food.carbs_per_100g),
        String(food.fat_per_100g),
        String(food.calories_per_100g),
        food.created_at,
        food.updated_at
      ])
    },
    macro_targets: {
      columns: ["id", "weight_kg", "protein_ratio", "carbs_ratio", "fat_ratio", "updated_at"],
      rows: [[
        String(db.target.id),
        String(db.target.weight_kg),
        String(db.target.protein_ratio),
        String(db.target.carbs_ratio),
        String(db.target.fat_ratio),
        db.target.updated_at
      ]]
    },
    weight_logs: {
      columns: ["weight_kg", "recorded_at"],
      rows: db.weightLogs.map((log) => [String(log.weight_kg), log.recorded_at])
    },
    target_change_logs: {
      columns: ["weight_kg", "protein_ratio", "carbs_ratio", "fat_ratio", "recorded_at"],
      rows: db.targetChangeLogs.map((log) => [
        String(log.weight_kg),
        String(log.protein_ratio),
        String(log.carbs_ratio),
        String(log.fat_ratio),
        log.recorded_at
      ])
    },
    meals: {
      columns: ["id", "date", "name", "confirmed", "confirmed_at", "created_at"],
      rows: db.meals.map((meal) => [
        String(meal.id),
        meal.date,
        meal.name,
        String(meal.confirmed),
        meal.confirmed_at,
        meal.created_at
      ])
    },
    meal_items: {
      columns: ["id", "meal_id", "food_id", "food_name", "grams", "protein", "carbs", "fat", "calories", "confirmed", "created_at"],
      rows: db.meals.flatMap((meal) =>
        meal.items.map((item) => [
          String(item.id),
          String(item.meal_id),
          String(item.food_id),
          item.food_name,
          String(item.grams),
          String(item.protein),
          String(item.carbs),
          String(item.fat),
          String(item.calories),
          String(item.confirmed),
          item.created_at
        ])
      )
    }
  };
  const data = tableData[tableName] ?? { columns: [], rows: [] };
  const totalRows = data.rows.length;
  const totalPages = Math.max(1, Math.ceil(totalRows / safePageSize));
  const normalizedPage = Math.min(safePage, totalPages);
  const start = (normalizedPage - 1) * safePageSize;
  return {
    name: tableName,
    columns: data.columns,
    rows: data.rows.slice(start, start + safePageSize),
    total_rows: totalRows,
    page: normalizedPage,
    page_size: safePageSize,
    total_pages: totalPages
  };
}

function buildDefaultPresetFoods(): Food[] {
  const createdAt = "2026-05-21 08:00:00";
  return presetFoodSeeds.map((food, index) => ({
    ...food,
    id: index + 1,
    gap_conversion_enabled: food.conversion_category === "fiber_vitamin" ? false : food.gap_conversion_enabled,
    source: "preset",
    created_at: createdAt,
    updated_at: createdAt
  }));
}

function normalizeFoodCategory(category: unknown): Food["conversion_category"] {
  if (category === "protein" || category === "fat" || category === "fiber_vitamin") {
    return category;
  }
  if (category === "none") {
    return "fiber_vitamin";
  }
  return "carbs";
}

function normalizeMealName(name: string) {
  if (name === "早餐" || name === "练前餐") return "第一餐";
  if (name === "午餐" || name === "练后餐") return "第二餐";
  if (name === "晚餐" || name === "补充餐") return "偷偷小吃一顿";
  return name;
}

function col(name: string, data_type: string, not_null: boolean, primary_key: boolean) {
  return { name, data_type, not_null, primary_key };
}

function convert(
  foods: Food[],
  category: "carbs" | "protein" | "fat",
  remaining: number,
  key: "protein_per_100g" | "carbs_per_100g" | "fat_per_100g"
) {
  return foods
    .filter((food) => food.conversion_category === category)
    .filter((food) => food.gap_conversion_enabled)
    .map((food) => {
    const per100 = food[key];
    const grams = per100 > 0 && remaining > 0 ? (remaining / per100) * 100 : 0;
    return {
      food_name: food.name,
      grams,
      calories: (grams / 100) * food.calories_per_100g,
      missing: false
    };
  });
}

function targetChanged(target: DbShape["target"], input: TargetInput) {
  return (
    Math.abs(target.weight_kg - input.weight_kg) > 0.001 ||
    Math.abs(target.protein_ratio - input.protein_ratio) > 0.001 ||
    Math.abs(target.carbs_ratio - input.carbs_ratio) > 0.001 ||
    Math.abs(target.fat_ratio - input.fat_ratio) > 0.001
  );
}

function logsThisWeek(logs: Array<{ recorded_at: string }>) {
  const [weekStart] = weekBounds();
  return logs.filter((log) => log.recorded_at >= weekStart);
}

function weekBounds() {
  const now = new Date();
  const day = now.getDay() || 7;
  const start = new Date(now);
  start.setDate(now.getDate() - day + 1);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(start.getDate() + 7);
  return [formatDateTime(start), formatDateTime(end)];
}

function today() {
  return new Date().toLocaleDateString("sv-SE");
}

function nowString() {
  const date = new Date();
  return formatDateTime(date);
}

function formatDateTime(date: Date) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}
