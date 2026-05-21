import { describe, expect, it } from "vitest";
import { commandArgs } from "./commandArgs";

describe("commandArgs", () => {
  it("uses Tauri camelCase command argument names without extra fields", () => {
    expect(commandArgs.deleteFood(3)).toEqual({ foodId: 3 });
    expect(commandArgs.deleteMeal(4)).toEqual({ mealId: 4 });
    expect(commandArgs.deleteMealItem(5)).toEqual({ itemId: 5 });
    expect(commandArgs.listHistory("2026-05-18", "2026-05-24")).toEqual({
      startDate: "2026-05-18",
      endDate: "2026-05-24"
    });
    expect(commandArgs.deleteHistoryDay("2026-05-20")).toEqual({ date: "2026-05-20" });
    expect(commandArgs.getTableData("foods", 2, 50)).toEqual({ tableName: "foods", page: 2, pageSize: 50 });
  });
});
