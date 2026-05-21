export type Food = {
  id: number;
  name: string;
  conversion_category: ConversionCategory;
  gap_conversion_enabled: boolean;
  source: FoodSource;
  preset_key: string | null;
  protein_per_100g: number;
  carbs_per_100g: number;
  fat_per_100g: number;
  calories_per_100g: number;
  created_at: string;
  updated_at: string;
};

export type FoodSource = "preset" | "custom";

export type NewFood = Omit<Food, "id" | "source" | "preset_key" | "created_at" | "updated_at">;

export type UpdateFoodInput = NewFood & {
  id: number;
};

export type ConversionCategory = "carbs" | "protein" | "fat" | "fiber_vitamin";

export type MacroTarget = {
  id: number;
  weight_kg: number;
  protein_ratio: number;
  carbs_ratio: number;
  fat_ratio: number;
  protein_target: number;
  carbs_target: number;
  fat_target: number;
  weekly_target_change_used: number;
  weekly_target_change_remaining: number;
  week_start: string;
  week_end: string;
  updated_at: string;
};

export type MealItem = {
  id: number;
  meal_id: number;
  food_id: number;
  food_name: string;
  grams: number;
  protein: number;
  carbs: number;
  fat: number;
  calories: number;
  confirmed: boolean;
  created_at: string;
};

export type Meal = {
  id: number;
  date: string;
  name: string;
  confirmed: boolean;
  confirmed_at: string | null;
  created_at: string;
  items: MealItem[];
};

export type MacroTotals = {
  protein: number;
  carbs: number;
  fat: number;
  calories: number;
};

export type ConversionResult = {
  food_name: string;
  grams: number | null;
  calories: number | null;
  missing: boolean;
};

export type Summary = {
  date: string;
  target: MacroTarget;
  consumed: MacroTotals;
  remaining: MacroTotals;
  carb_conversions: ConversionResult[];
  protein_conversions: ConversionResult[];
  fat_conversions: ConversionResult[];
};

export type HistoryDay = {
  date: string;
  meal_count: number;
  totals: MacroTotals;
  meals: Meal[];
};

export type DbColumnInfo = {
  name: string;
  data_type: string;
  not_null: boolean;
  primary_key: boolean;
};

export type DbTableInfo = {
  name: string;
  row_count: number;
  columns: DbColumnInfo[];
};

export type DbTableData = {
  name: string;
  columns: string[];
  rows: Array<Array<string | null>>;
  total_rows: number;
  page: number;
  page_size: number;
  total_pages: number;
};

export type TargetInput = {
  weight_kg: number;
  protein_ratio: number;
  carbs_ratio: number;
  fat_ratio: number;
};

export type UpsertMealItemInput = {
  id?: number;
  meal_id: number;
  food_id: number;
  grams: number;
  confirmed: boolean;
};
