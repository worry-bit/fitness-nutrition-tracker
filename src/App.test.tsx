import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Food, HistoryDay, MacroTarget, Meal, Summary, UpdateFoodInput, UpsertMealItemInput } from "./lib/types";

const apiMock = vi.hoisted(() => ({
  listFoods: vi.fn(),
  createFood: vi.fn(),
  updateFood: vi.fn(),
  deleteFood: vi.fn(),
  getTarget: vi.fn(),
  updateTarget: vi.fn(),
  getTodayMeals: vi.fn(),
  addMeal: vi.fn(),
  renameMeal: vi.fn(),
  deleteMeal: vi.fn(),
  upsertMealItem: vi.fn(),
  deleteMealItem: vi.fn(),
  confirmMeal: vi.fn(),
  clearTodayIntake: vi.fn(),
  getTodaySummary: vi.fn(),
  listHistory: vi.fn(),
  deleteHistoryDay: vi.fn(),
  getDatabaseInfo: vi.fn(),
  getTableData: vi.fn()
}));

vi.mock("./lib/api", () => ({ api: apiMock }));

import { App } from "./App";

const target: MacroTarget = {
  id: 1,
  weight_kg: 70,
  protein_ratio: 1.6,
  carbs_ratio: 3,
  fat_ratio: 0.8,
  protein_target: 112,
  carbs_target: 210,
  fat_target: 56,
  weekly_target_change_used: 1,
  weekly_target_change_remaining: 2,
  week_start: "2026-05-18 00:00:00",
  week_end: "2026-05-25 00:00:00",
  updated_at: "2026-05-20 08:00:00"
};

const food: Food = {
  id: 2,
  name: "鸡肉",
  conversion_category: "protein",
  gap_conversion_enabled: true,
  source: "custom",
  preset_key: null,
  protein_per_100g: 20,
  carbs_per_100g: 0,
  fat_per_100g: 5,
  calories_per_100g: 130,
  created_at: "2026-05-20 08:00:00",
  updated_at: "2026-05-20 08:00:00"
};

function summary(): Summary {
  return {
    date: "2026-05-20",
    target,
    consumed: { protein: 20, carbs: 0, fat: 5, calories: 130 },
    remaining: { protein: 92, carbs: 210, fat: 51, calories: 0 },
    carb_conversions: [
      { food_name: "米饭", grams: 123.6, calories: 50.5, missing: false },
      { food_name: "馒头", grams: 88.4, calories: 211.2, missing: false }
    ],
    protein_conversions: [],
    fat_conversions: []
  };
}

function mealWithItem(grams = 100): Meal[] {
  return [
    {
      id: 7,
      date: "2026-05-20",
      name: "第一餐",
      confirmed: false,
      confirmed_at: null,
      created_at: "2026-05-20 08:00:00",
      items: [
        {
          id: 11,
          meal_id: 7,
          food_id: 2,
          food_name: "鸡肉",
          grams,
          protein: (20 * grams) / 100,
          carbs: 0,
          fat: (5 * grams) / 100,
          calories: (130 * grams) / 100,
          confirmed: true,
          created_at: "2026-05-20 08:00:00"
        }
      ]
    }
  ];
}

function historyDay(date = "2026-05-20"): HistoryDay {
  const meals = mealWithItem();
  return {
    date,
    meal_count: meals.length,
    totals: { protein: 20, carbs: 0, fat: 5, calories: 130 },
    meals: meals.map((meal) => ({ ...meal, date }))
  };
}

describe("App meal item editing and remove flows", () => {
  let meals: Meal[];
  let foods: Food[];

  beforeEach(() => {
    meals = mealWithItem();
    foods = [food];
    localStorage.clear();
    vi.clearAllMocks();

    apiMock.listFoods.mockImplementation(async () => foods);
    apiMock.getTarget.mockImplementation(async () => target);
    apiMock.updateTarget.mockImplementation(async () => ({
      ...target,
      weight_kg: 71,
      protein_target: 113.6,
      weekly_target_change_used: 2,
      weekly_target_change_remaining: 1
    }));
    apiMock.getTodayMeals.mockImplementation(async () => meals);
    apiMock.getTodaySummary.mockImplementation(async () => summary());
    apiMock.listHistory.mockResolvedValue([]);
    apiMock.deleteHistoryDay.mockResolvedValue([]);
    apiMock.getDatabaseInfo.mockResolvedValue([
      {
        name: "foods",
        row_count: 2,
        columns: [
          { name: "id", data_type: "INTEGER", not_null: true, primary_key: true },
          { name: "name", data_type: "TEXT", not_null: true, primary_key: false }
        ]
      }
    ]);
    apiMock.getTableData.mockResolvedValue({
      name: "foods",
      columns: ["id", "name"],
      rows: [["1", "鸡肉"]],
      total_rows: 2,
      page: 1,
      page_size: 20,
      total_pages: 1
    });
    apiMock.upsertMealItem.mockImplementation(async (input: UpsertMealItemInput) => {
      meals = mealWithItem(input.grams);
      return meals;
    });
    apiMock.deleteMealItem.mockImplementation(async (itemId: number) => {
      meals = meals.map((meal) => ({
        ...meal,
        items: meal.items.filter((item) => item.id !== itemId)
      }));
      return meals;
    });
    apiMock.deleteMeal.mockImplementation(async (mealId: number) => {
      meals = meals.filter((meal) => meal.id !== mealId);
      return meals;
    });
    apiMock.addMeal.mockImplementation(async (name: string) => {
      meals = [
        ...meals,
        {
          id: 20 + meals.length,
          date: "2026-05-20",
          name,
          confirmed: false,
          confirmed_at: null,
          created_at: "2026-05-20 09:00:00",
          items: []
        }
      ];
      return meals;
    });
    apiMock.renameMeal.mockImplementation(async (mealId: number, name: string) => {
      meals = meals.map((meal) => (meal.id === mealId ? { ...meal, name } : meal));
      return meals;
    });
    apiMock.updateFood.mockImplementation(async (input: UpdateFoodInput) => {
      const existing = foods.find((item) => item.id === input.id);
      if (!existing) throw new Error("食物不存在。");
      const updated = { ...existing, ...input, updated_at: "2026-05-20 09:00:00" };
      foods = foods.map((item) => (item.id === input.id ? updated : item));
      return updated;
    });
    apiMock.deleteFood.mockImplementation(async (foodId: number) => {
      foods = foods.filter((item) => item.id !== foodId);
      return foods;
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("updates an existing confirmed meal item after clicking modify and confirm again", async () => {
    const user = userEvent.setup();
    render(<App />);

    const gramsInput = (await screen.findByDisplayValue("100")) as HTMLInputElement;
    const row = gramsInput.closest(".meal-item") as HTMLElement;

    await user.click(within(row).getByRole("button", { name: /修改/ }));
    expect(gramsInput).not.toBeDisabled();

    await user.clear(gramsInput);
    await user.type(gramsInput, "150");
    await user.click(within(row).getByRole("button", { name: /确认/ }));

    await waitFor(() => {
      expect(apiMock.upsertMealItem).toHaveBeenCalledWith({
        id: 11,
        meal_id: 7,
        food_id: 2,
        grams: 150,
        confirmed: true
      });
    });
    await waitFor(() => expect(screen.getByDisplayValue("150")).toBeDisabled());
  });

  it("removes a meal item only after the in-app double confirmation", async () => {
    const user = userEvent.setup();
    render(<App />);

    await screen.findByDisplayValue("100");
    await user.click(screen.getByLabelText("移除食物记录"));
    expect(apiMock.deleteMealItem).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "继续" }));
    expect(apiMock.deleteMealItem).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "确认移除" }));
    await waitFor(() => expect(apiMock.deleteMealItem).toHaveBeenCalledWith(11));
  });

  it("removes meals and foods through the same in-app double confirmation flow", async () => {
    const user = userEvent.setup();
    render(<App />);

    await screen.findByText("当前已经录入食物");

    await user.click(screen.getByLabelText("移除第一餐"));
    await user.click(screen.getByRole("button", { name: "继续" }));
    await user.click(screen.getByRole("button", { name: "确认移除" }));
    await waitFor(() => expect(apiMock.deleteMeal).toHaveBeenCalledWith(7));

    await user.click(screen.getByLabelText("移除鸡肉"));
    await user.click(screen.getByRole("button", { name: "继续" }));
    await user.click(screen.getByRole("button", { name: "确认移除" }));
    await waitFor(() => expect(apiMock.deleteFood).toHaveBeenCalledWith(2));
  });

  it("adds snack meals with readable generated names and renames a meal inline", async () => {
    const user = userEvent.setup();
    render(<App />);

    await screen.findByText("当前已经录入食物");
    await user.click(screen.getByRole("button", { name: /新增餐/ }));
    await waitFor(() => expect(apiMock.addMeal).toHaveBeenCalledWith("偷偷小吃一顿"));

    await user.click(screen.getByLabelText("修改第一餐名称"));
    const nameInput = screen.getByLabelText("修改第一餐名称");
    await user.clear(nameInput);
    await user.type(nameInput, "训练后加餐");
    await user.click(screen.getByLabelText("保存餐次名称"));

    await waitFor(() => expect(apiMock.renameMeal).toHaveBeenCalledWith(7, "训练后加餐"));
  });

  it("shows units in the food entry form", async () => {
    const user = userEvent.setup();
    render(<App />);

    await screen.findByText("当前已经录入食物");
    await user.click(screen.getByRole("button", { name: /录入新食物/ }));

    const form = document.querySelector(".food-form") as HTMLElement;
    expect(within(form).getAllByText("克")).toHaveLength(3);
    expect(within(form).getAllByText("kcal").length).toBeGreaterThan(0);
    expect(within(form).getByRole("option", { name: "纤维素&维生素" })).toBeInTheDocument();
    expect(within(form).getByLabelText("是否计入缺口换算说明")).toHaveAttribute(
      "title",
      "选择缺口换算为是则会在上方的缺口换算中显示该食物"
    );
  });

  it("converts kJ to kcal and fills the calories input", async () => {
    const user = userEvent.setup();
    render(<App />);

    await screen.findByText("当前已经录入食物");
    await user.click(screen.getByRole("button", { name: /录入新食物/ }));

    const form = document.querySelector(".food-form") as HTMLElement;
    await user.type(within(form).getByLabelText("每100克热量 kJ"), "418.4");
    expect(within(form).getByLabelText("换算后的 kcal")).toHaveTextContent("100.0kcal");

    await user.click(within(form).getByRole("button", { name: "确认换算" }));
    expect(within(form).getByLabelText("每100克热量")).toHaveValue("100.0");
  });

  it("updates food name while editing an existing food", async () => {
    const user = userEvent.setup();
    render(<App />);

    await screen.findByText("当前已经录入食物");
    await user.click(screen.getByLabelText("编辑鸡肉"));

    const form = document.querySelector(".food-form") as HTMLElement;
    const nameInput = within(form).getByLabelText("食物名称");
    await user.clear(nameInput);
    await user.type(nameInput, "鸡胸肉");
    await user.click(within(form).getByRole("button", { name: "确认修改" }));

    await waitFor(() =>
      expect(apiMock.updateFood).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 2,
          name: "鸡胸肉"
        })
      )
    );
  });

  it("opens a categorized matrix picker for meal food selection", async () => {
    foods = [
      food,
      {
        ...food,
        id: 3,
        name: "米饭",
        conversion_category: "carbs",
        protein_per_100g: 3,
        carbs_per_100g: 26,
        fat_per_100g: 1,
        calories_per_100g: 116,
        created_at: "2026-05-20 08:10:00",
        updated_at: "2026-05-20 08:10:00"
      }
    ];
    const user = userEvent.setup();
    render(<App />);

    await screen.findByDisplayValue("100");
    await user.click(screen.getByRole("button", { name: /添加食物/ }));
    await user.click(screen.getByRole("button", { name: "选择食物" }));

    const picker = await screen.findByRole("dialog", { name: "食物选择器" });
    expect(within(picker).getAllByText("蛋白质").length).toBeGreaterThan(0);
    expect(within(picker).getAllByText("碳水").length).toBeGreaterThan(0);

    await user.click(within(picker).getByRole("button", { name: /米饭/ }));
    expect(screen.queryByRole("dialog", { name: "食物选择器" })).not.toBeInTheDocument();
  });

  it("shows total target calories and integer conversion values", async () => {
    render(<App />);

    expect(await screen.findByText("总热量目标")).toBeInTheDocument();
    expect(screen.getByText("1792.0")).toBeInTheDocument();
    expect(screen.getByLabelText("总热量目标 1792.0kcal")).toHaveClass("macro-value");
    expect(screen.getByText("124g / 51kcal")).toBeInTheDocument();
    expect(screen.getByLabelText("缺口换算说明")).toHaveAttribute(
      "title",
      expect.stringContaining("缺口换算指的是今天你剩余要吃的单一营养素")
    );
  });

  it("groups foods by conversion category and exposes per-100g nutrition on hover title", async () => {
    foods = [
      food,
      {
        ...food,
        id: 3,
        name: "米饭",
        conversion_category: "carbs",
        protein_per_100g: 3,
        carbs_per_100g: 26,
        fat_per_100g: 1,
        calories_per_100g: 116,
        created_at: "2026-05-20 08:10:00",
        updated_at: "2026-05-20 08:10:00"
      },
      {
        ...food,
        id: 4,
        name: "蛋黄",
        conversion_category: "fat",
        protein_per_100g: 16,
        carbs_per_100g: 4,
        fat_per_100g: 27,
        calories_per_100g: 322,
        created_at: "2026-05-20 08:20:00",
        updated_at: "2026-05-20 08:20:00"
      },
      {
        ...food,
        id: 5,
        name: "菠菜",
        conversion_category: "fiber_vitamin",
        gap_conversion_enabled: false,
        protein_per_100g: 1,
        carbs_per_100g: 2,
        fat_per_100g: 3,
        calories_per_100g: 39,
        created_at: "2026-05-20 08:30:00",
        updated_at: "2026-05-20 08:30:00"
      }
    ];

    render(<App />);

    await screen.findByText("当前已经录入食物");
    expect(screen.getAllByText("蛋白质").length).toBeGreaterThan(0);
    expect(screen.getAllByText("碳水").length).toBeGreaterThan(0);
    expect(screen.getAllByText("脂肪").length).toBeGreaterThan(0);
    expect(screen.getByText("纤维素&维生素")).toBeInTheDocument();
    expect(screen.getByTitle("每100克：蛋白 20克，碳水 0克，脂肪 5克，热量 130kcal")).toBeInTheDocument();
  });

  it("shows preset and custom foods together in the current food library", async () => {
    foods = [
      {
        ...food,
        id: 3,
        name: "鸡胸肉",
        source: "preset",
        preset_key: "chicken_breast",
        updated_at: "2026-05-20 08:30:00"
      },
      food
    ];

    render(<App />);

    await screen.findByText("当前已经录入食物");
    expect(screen.queryByText("预制食物")).not.toBeInTheDocument();
    expect(screen.queryByText("用户自定义食物")).not.toBeInTheDocument();
    expect(screen.getByText("鸡胸肉")).toBeInTheDocument();
    expect(screen.getAllByText("鸡肉").length).toBeGreaterThan(0);
  });

  it("locks target inputs, confirms target updates with double confirmation, and disables editing when weekly chances are exhausted", async () => {
    const user = userEvent.setup();
    render(<App />);

    const weightInput = (await screen.findByLabelText("体重 kg")) as HTMLInputElement;
    expect(weightInput).toBeDisabled();

    await user.click(screen.getByRole("button", { name: /修改目标/ }));
    expect(weightInput).not.toBeDisabled();
    await user.clear(weightInput);
    await user.type(weightInput, "71");
    await user.click(screen.getByRole("button", { name: /确认目标/ }));

    expect(screen.getByText(/本周还可修改 2 次/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "继续" }));
    expect(screen.getByText("系统提示你最佳减脂摄入调整建议一周一次哦。")).toBeInTheDocument();
    await user.click(within(screen.getByRole("dialog", { name: "确认目标" })).getByRole("button", { name: "确认目标" }));

    await waitFor(() =>
      expect(apiMock.updateTarget).toHaveBeenCalledWith({
        weight_kg: 71,
        protein_ratio: 1.6,
        carbs_ratio: 3,
        fat_ratio: 0.8
      })
    );
    await waitFor(() => expect(screen.getByLabelText("体重 kg")).toBeDisabled());
  });

  it("opens paginated database data in a modal and closes it with x", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("button", { name: /数据库信息/ }));
    await screen.findByText("当前 SQLite 数据库");
    await user.click(screen.getByRole("button", { name: "2 行" }));

    await waitFor(() => expect(apiMock.getTableData).toHaveBeenCalledWith("foods", 1, 20));
    expect(await screen.findByRole("dialog", { name: "foods" })).toBeInTheDocument();
    expect(screen.getByText("鸡肉")).toBeInTheDocument();

    await user.click(screen.getByLabelText("关闭表数据"));
    expect(screen.queryByRole("dialog", { name: "foods" })).not.toBeInTheDocument();
  });

  it("disables target editing and shows the exhausted weekly hint when target changes are used up", async () => {
    apiMock.getTarget.mockResolvedValueOnce({
      ...target,
      weekly_target_change_used: 3,
      weekly_target_change_remaining: 0
    });

    render(<App />);

    const editButton = await screen.findByRole("button", { name: /修改目标/ });
    expect(editButton).toBeDisabled();
    expect(screen.getByTitle("本周修改次数已经用完请下周一0点之后再修改")).toBeInTheDocument();
  });

  it("requests the selected seven-day history window and refreshes back to the latest window", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("button", { name: /历史饮食/ }));
    await waitFor(() => expect(apiMock.listHistory).toHaveBeenCalled());

    const dateInput = screen.getByLabelText("选择日期") as HTMLInputElement;
    await user.type(dateInput, "2026-05-20");
    await waitFor(() => expect(apiMock.listHistory).toHaveBeenCalledWith("2026-05-18", "2026-05-24"));

    await user.click(screen.getByRole("button", { name: /刷新历史/ }));
    await waitFor(() => expect(dateInput.value).toBe(""));
  });

  it("deletes a history day after the in-app double confirmation", async () => {
    const user = userEvent.setup();
    apiMock.listHistory.mockResolvedValue([historyDay("2026-05-20")]);
    render(<App />);

    await user.click(screen.getByRole("button", { name: /历史饮食/ }));
    await screen.findByText("2026-05-20");
    await user.click(screen.getByLabelText("移除2026-05-20记录"));
    expect(apiMock.deleteHistoryDay).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "继续" }));
    expect(apiMock.deleteHistoryDay).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "确认移除" }));
    await waitFor(() => expect(apiMock.deleteHistoryDay).toHaveBeenCalledWith("2026-05-20"));
  });

  it("shows meal intake time in history instead of unconfirmed wording", async () => {
    apiMock.listHistory.mockResolvedValue([
      {
        ...historyDay("2026-05-20"),
        meals: mealWithItem().map((meal) => ({
          ...meal,
          confirmed: true,
          confirmed_at: "2026-05-20 08:36:00"
        }))
      }
    ]);

    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("button", { name: /历史饮食/ }));

    expect(await screen.findByText("摄入时间：08:36")).toBeInTheDocument();
    expect(screen.queryByText("未确认餐次")).not.toBeInTheDocument();
  });
});
