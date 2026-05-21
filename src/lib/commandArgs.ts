export const commandArgs = {
  deleteFood(foodId: number) {
    return { foodId };
  },
  deleteMeal(mealId: number) {
    return { mealId };
  },
  renameMeal(mealId: number, name: string) {
    return { mealId, name };
  },
  deleteMealItem(itemId: number) {
    return { itemId };
  },
  listHistory(startDate: string, endDate: string) {
    return { startDate, endDate };
  },
  deleteHistoryDay(date: string) {
    return { date };
  },
  getTableData(tableName: string, page: number, pageSize: number) {
    return { tableName, page, pageSize };
  }
};
