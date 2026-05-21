import {
  Beef,
  Calculator,
  CalendarCheck,
  Check,
  ChevronDown,
  ClipboardList,
  Database,
  Edit3,
  Egg,
  Flame,
  Info,
  Plus,
  RefreshCcw,
  Soup,
  Save,
  Scale,
  TableProperties,
  Wheat,
  X,
  Pencil
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api } from "./lib/api";
import type {
  ConversionResult,
  DbTableData,
  DbTableInfo,
  Food,
  HistoryDay,
  MacroTarget,
  MacroTotals,
  Meal,
  Summary,
  UpsertMealItemInput
} from "./lib/types";

type DraftItem = {
  id?: number;
  meal_id: number;
  food_id: string;
  grams: string;
  confirmed: boolean;
  editing: boolean;
};

type FoodDraft = {
  name: string;
  conversion_category: Food["conversion_category"];
  gap_conversion_enabled: boolean;
  protein_per_100g: string;
  carbs_per_100g: string;
  fat_per_100g: string;
  calories_per_100g: string;
};

type ConfirmRequest = {
  title: string;
  message: string;
  secondMessage: string;
  actionLabel: string;
  onConfirm: () => Promise<void>;
  step: 1 | 2;
};

const emptyFood: FoodDraft = {
  name: "",
  conversion_category: "carbs",
  gap_conversion_enabled: true,
  protein_per_100g: "",
  carbs_per_100g: "",
  fat_per_100g: "",
  calories_per_100g: ""
};

const conversionHelpText =
  "缺口换算指的是今天你剩余要吃的单一营养素换算成食物需要多少克，比如今天还剩257克碳水和116克蛋白质，那么碳水换算成麦片需要330克或者换算成馒头需要547克。同理蛋白质换算里面显示的就是要补充完116克蛋白质需要1006克鸡蛋白或者463克鸡腿肉。这个功能的目的是可以了解还需要吃多少克的某个食物就可以满足今日剩余某个营养素所需";

const gapToggleHelpText = "选择缺口换算为是则会在上方的缺口换算中显示该食物";

export function App() {
  const [activeView, setActiveView] = useState<"calculator" | "history" | "database">("calculator");
  const [foods, setFoods] = useState<Food[]>([]);
  const [target, setTarget] = useState<MacroTarget | null>(null);
  const [targetDraft, setTargetDraft] = useState({
    weight_kg: "70",
    protein_ratio: "1.6",
    carbs_ratio: "3",
    fat_ratio: "0.8"
  });
  const [meals, setMeals] = useState<Meal[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [drafts, setDrafts] = useState<Record<string, DraftItem[]>>({});
  const [newMealName, setNewMealName] = useState("");
  const [showFoodForm, setShowFoodForm] = useState(false);
  const [newFood, setNewFood] = useState<FoodDraft>(emptyFood);
  const [energyKj, setEnergyKj] = useState("");
  const [editingFoodId, setEditingFoodId] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [historyDays, setHistoryDays] = useState<HistoryDay[]>([]);
  const [dbInfo, setDbInfo] = useState<DbTableInfo[]>([]);
  const [tableData, setTableData] = useState<DbTableData | null>(null);
  const [tablePageSize, setTablePageSize] = useState(20);
  const [historyStartDate, setHistoryStartDate] = useState(defaultHistoryRange().startDate);
  const [historyEndDate, setHistoryEndDate] = useState(defaultHistoryRange().endDate);
  const [historySelectedDate, setHistorySelectedDate] = useState("");
  const [targetEditing, setTargetEditing] = useState(false);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  useEffect(() => {
    refreshAll();
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = new Date();
      const key = now.toLocaleDateString("sv-SE");
      const alreadyRefreshed = localStorage.getItem("fitness-last-8am-refresh") === key;
      if (now.getHours() >= 8 && !alreadyRefreshed) {
        localStorage.setItem("fitness-last-8am-refresh", key);
        refreshAll("daily");
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (activeView === "history") {
      loadHistory(historyStartDate, historyEndDate);
    }
    if (activeView === "database") {
      loadDatabaseInfo();
    }
  }, [activeView]);

  async function refreshAll(mode: "normal" | "daily" = "normal") {
    await handle(async () => {
      const [foodList, targetValue, mealList, summaryValue] = await Promise.all([
        api.listFoods(),
        api.getTarget(),
        api.getTodayMeals(),
        api.getTodaySummary()
      ]);
      setFoods(foodList);
      setTarget(targetValue);
      setTargetDraft({
        weight_kg: String(targetValue.weight_kg),
        protein_ratio: String(targetValue.protein_ratio),
        carbs_ratio: String(targetValue.carbs_ratio),
        fat_ratio: String(targetValue.fat_ratio)
      });
      setMeals(mealList);
      setSummary(summaryValue);
      seedDrafts(mealList);
      if (mode === "daily") {
        setMessage("已执行早上8点自动刷新检查，已确认记录会保留在数据库。");
      }
    });
  }

  async function loadHistory(startDate = historyStartDate, endDate = historyEndDate) {
    await handle(async () => {
      setHistoryDays(await api.listHistory(startDate, endDate));
    });
  }

  async function resetHistory() {
    const range = defaultHistoryRange();
    setHistorySelectedDate("");
    setHistoryStartDate(range.startDate);
    setHistoryEndDate(range.endDate);
    await loadHistory(range.startDate, range.endDate);
  }

  async function selectHistoryDate(date: string) {
    setHistorySelectedDate(date);
    if (!date) {
      await resetHistory();
      return;
    }
    const range = centeredHistoryRange(date);
    setHistoryStartDate(range.startDate);
    setHistoryEndDate(range.endDate);
    await loadHistory(range.startDate, range.endDate);
  }

  function deleteHistoryDay(date: string) {
    requestDoubleConfirm({
      title: "移除当天记录",
      message: `确认移除 ${date} 的全部饮食记录？`,
      secondMessage: "再次确认移除？该日餐次和食物记录会从数据库中直接移除，不保留存档。",
      actionLabel: "确认移除",
      onConfirm: async () => {
        await handle(async () => {
          await api.deleteHistoryDay(date);
          await loadHistory(historyStartDate, historyEndDate);
          setMessage(`${date} 的饮食记录已移除。`);
        });
      }
    });
  }

  async function loadDatabaseInfo() {
    await handle(async () => {
      setDbInfo(await api.getDatabaseInfo());
      if (tableData) {
        setTableData(await api.getTableData(tableData.name, tableData.page, tableData.page_size));
      }
    });
  }

  async function showTableData(tableName: string, page = 1, pageSize = tablePageSize) {
    await handle(async () => {
      setTablePageSize(pageSize);
      setTableData(await api.getTableData(tableName, page, pageSize));
    });
  }

  async function refreshFoods() {
    setFoods(await api.listFoods());
  }

  function seedDrafts(mealList: Meal[]) {
    setDrafts(() => {
      const next: Record<string, DraftItem[]> = {};
      for (const meal of mealList) {
        const key = String(meal.id);
        next[key] = meal.items.map((item) => ({
          id: item.id,
          meal_id: meal.id,
          food_id: String(item.food_id),
          grams: String(item.grams),
          confirmed: item.confirmed,
          editing: false
        }));
        if (next[key].length === 0) {
          next[key] = [{ meal_id: meal.id, food_id: "", grams: "", confirmed: false, editing: true }];
        }
      }
      return next;
    });
  }

  async function refreshMealsAndSummary() {
    const [mealList, summaryValue] = await Promise.all([api.getTodayMeals(), api.getTodaySummary()]);
    setMeals(mealList);
    setSummary(summaryValue);
    seedDrafts(mealList);
  }

  function onTargetButtonClick() {
    if (!targetEditing) {
      setTargetEditing(true);
      return;
    }
    const remaining = target?.weekly_target_change_remaining ?? 0;
    if (remaining <= 0) {
      setError("本周修改次数已经用完请下周一0点之后再修改");
      return;
    }
    requestDoubleConfirm({
      title: "确认目标",
      message: `本周还可修改 ${remaining} 次。确认后如果目标发生变化，会占用一次本周修改机会。`,
      secondMessage: "系统提示你最佳减脂摄入调整建议一周一次哦。",
      actionLabel: "确认目标",
      onConfirm: saveTarget
    });
  }

  async function saveTarget() {
    await handle(async () => {
      const input = {
        weight_kg: Number(targetDraft.weight_kg),
        protein_ratio: Number(targetDraft.protein_ratio),
        carbs_ratio: Number(targetDraft.carbs_ratio),
        fat_ratio: Number(targetDraft.fat_ratio)
      };
      assertRange(input.weight_kg, "体重");
      assertRange(input.protein_ratio, "蛋白质比例");
      assertRange(input.carbs_ratio, "碳水比例");
      assertRange(input.fat_ratio, "脂肪比例");
      const next = await api.updateTarget({
        weight_kg: input.weight_kg,
        protein_ratio: input.protein_ratio,
        carbs_ratio: input.carbs_ratio,
        fat_ratio: input.fat_ratio
      });
      setTarget(next);
      setTargetDraft({
        weight_kg: String(next.weight_kg),
        protein_ratio: String(next.protein_ratio),
        carbs_ratio: String(next.carbs_ratio),
        fat_ratio: String(next.fat_ratio)
      });
      setTargetEditing(false);
      await refreshMealsAndSummary();
      setMessage("目标已确认，修改次数已按自然周保存。");
    });
  }

  async function saveFood() {
    await handle(async () => {
      const editingId = editingFoodId;
      assertRange(Number(newFood.protein_per_100g), "每100克蛋白质");
      assertRange(Number(newFood.carbs_per_100g), "每100克碳水");
      assertRange(Number(newFood.fat_per_100g), "每100克脂肪");
      assertRange(Number(newFood.calories_per_100g), "每100克热量");
      const payload = {
        name: newFood.name,
        conversion_category: newFood.conversion_category,
        gap_conversion_enabled: newFood.conversion_category === "fiber_vitamin" ? false : newFood.gap_conversion_enabled,
        protein_per_100g: Number(newFood.protein_per_100g),
        carbs_per_100g: Number(newFood.carbs_per_100g),
        fat_per_100g: Number(newFood.fat_per_100g),
        calories_per_100g: Number(newFood.calories_per_100g)
      };
      if (editingId !== null) {
        await api.updateFood({ id: editingId, ...payload });
      } else {
        await api.createFood(payload);
      }
      setNewFood(emptyFood);
      setEnergyKj("");
      setEditingFoodId(null);
      setShowFoodForm(false);
      await refreshAll();
      setMessage(editingId !== null ? "食物已更新。" : "食物已录入，餐次下拉框会读取最新列表。");
    });
  }

  function editFood(food: Food) {
    setEditingFoodId(food.id);
    setNewFood({
      name: food.name,
      conversion_category: food.conversion_category,
      gap_conversion_enabled: food.gap_conversion_enabled,
      protein_per_100g: String(food.protein_per_100g),
      carbs_per_100g: String(food.carbs_per_100g),
      fat_per_100g: String(food.fat_per_100g),
      calories_per_100g: String(food.calories_per_100g)
    });
    setEnergyKj("");
    setShowFoodForm(true);
  }

  function deleteFood(foodId: number, name: string) {
    requestDoubleConfirm({
      title: "移除食物",
      message: `确认移除「${name}」？它不会再出现在下拉框和当前食物列表中。`,
      secondMessage: `再次确认移除「${name}」？历史记录仍会保留。`,
      actionLabel: "确认移除",
      onConfirm: async () => {
        await handle(async () => {
          const nextFoods = await api.deleteFood(foodId);
          setFoods(nextFoods);
          if (editingFoodId === foodId) {
            setEditingFoodId(null);
            setNewFood(emptyFood);
            setEnergyKj("");
            setShowFoodForm(false);
          }
          await refreshMealsAndSummary();
          setSummary(await api.getTodaySummary());
          setMessage(`已移除食物：${name}`);
        });
      }
    });
  }

  async function addMeal() {
    await handle(async () => {
      const name = newMealName.trim() || nextSnackMealName(meals);
      const mealList = await api.addMeal(name);
      setMeals(mealList);
      seedDrafts(mealList);
      setNewMealName("");
      setMessage("新餐次已添加。");
    });
  }

  async function renameMeal(mealId: number, name: string) {
    await handle(async () => {
      const mealList = await api.renameMeal(mealId, name);
      setMeals(mealList);
      seedDrafts(mealList);
      setMessage("餐次名称已更新。");
    });
  }

  function deleteMeal(mealId: number, name: string) {
    requestDoubleConfirm({
      title: "移除餐次",
      message: `确认移除「${name}」？该餐下面的食物记录也会一起移除。`,
      secondMessage: `再次确认移除「${name}」？这个操作会影响今日统计。`,
      actionLabel: "确认移除",
      onConfirm: async () => {
        await handle(async () => {
          const mealList = await api.deleteMeal(mealId);
          setMeals(mealList);
          seedDrafts(mealList);
          setSummary(await api.getTodaySummary());
          setMessage(`已移除餐次：${name}`);
        });
      }
    });
  }

  async function confirmDraft(draft: DraftItem) {
    await handle(async () => {
      if (!draft.food_id || !draft.grams) {
        throw new Error("请选择食物并输入克数。");
      }
      assertRange(Number(draft.grams), "克数", false);
      const input: UpsertMealItemInput = {
        id: draft.id,
        meal_id: draft.meal_id,
        food_id: Number(draft.food_id),
        grams: Number(draft.grams),
        confirmed: true
      };
      const mealList = await api.upsertMealItem(input);
      setMeals(mealList);
      await refreshMealsAndSummary();
      setMessage("该食物条目已确认保存并锁定。");
    });
  }

  function deleteDraft(mealId: number, index: number, draft: DraftItem) {
    requestDoubleConfirm({
      title: "移除食物记录",
      message: "确认移除这条食物记录？",
      secondMessage: "再次确认移除？移除后这条记录不会再计入今日统计。",
      actionLabel: "确认移除",
      onConfirm: async () => {
        if (!draft.id) {
          setDrafts((current) => ({
            ...current,
            [mealId]: (current[mealId] ?? []).filter((_, currentIndex) => currentIndex !== index)
          }));
          setMessage("食物记录已移除。");
          return;
        }
        await handle(async () => {
          const mealList = await api.deleteMealItem(draft.id!);
          setMeals(mealList);
          seedDrafts(mealList);
          setSummary(await api.getTodaySummary());
          setMessage("食物记录已移除。");
        });
      }
    });
  }

  function requestDoubleConfirm(request: Omit<ConfirmRequest, "step">) {
    setError("");
    setConfirmBusy(false);
    setConfirmRequest({ ...request, step: 1 });
  }

  async function confirmPendingAction() {
    if (!confirmRequest) {
      return;
    }
    if (confirmRequest.step === 1) {
      setConfirmRequest({ ...confirmRequest, step: 2 });
      return;
    }
    setConfirmBusy(true);
    try {
      await confirmRequest.onConfirm();
      setConfirmRequest(null);
    } finally {
      setConfirmBusy(false);
    }
  }

  function addDraft(mealId: number) {
    setDrafts((current) => ({
      ...current,
      [mealId]: [
        ...(current[mealId] ?? []),
        { meal_id: mealId, food_id: "", grams: "", confirmed: false, editing: true }
      ]
    }));
  }

  function updateDraft(mealId: number, index: number, patch: Partial<DraftItem>) {
    setDrafts((current) => {
      const rows = [...(current[mealId] ?? [])];
      rows[index] = { ...rows[index], ...patch };
      return { ...current, [mealId]: rows };
    });
  }

  async function handle(work: () => Promise<void>) {
    setError("");
    setMessage("");
    try {
      await work();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  const currentTarget = useMemo(() => {
    const weight = Number(targetDraft.weight_kg) || 0;
    const protein = weight * (Number(targetDraft.protein_ratio) || 0);
    const carbs = weight * (Number(targetDraft.carbs_ratio) || 0);
    const fat = weight * (Number(targetDraft.fat_ratio) || 0);
    return {
      protein,
      carbs,
      fat,
      calories: protein * 4 + carbs * 4 + fat * 9
    };
  }, [targetDraft]);

  const groupedFoods = useMemo(() => groupFoodsByCategory(foods), [foods]);

  return (
    <div className="app-layout">
      <aside className="sidebar">
        <div className="brand-block">
          <p className="eyebrow">本地 SQLite 桌面工具</p>
          <strong>饮食记录</strong>
        </div>
        <button
          className={activeView === "calculator" ? "nav-item active" : "nav-item"}
          onClick={() => setActiveView("calculator")}
        >
          <Calculator size={18} />
          当前计算器
        </button>
        <button
          className={activeView === "history" ? "nav-item active" : "nav-item"}
          onClick={() => setActiveView("history")}
        >
          <ClipboardList size={18} />
          历史饮食
        </button>
        <button
          className={activeView === "database" ? "nav-item active" : "nav-item"}
          onClick={() => setActiveView("database")}
        >
          <TableProperties size={18} />
          数据库信息
        </button>
      </aside>

      <main className="shell">
      <header className="app-header">
        <div>
          <p className="eyebrow">{summary?.date ?? "今日"} · 每天早上8点自动刷新检查</p>
          <h1>
            {activeView === "calculator" && "健身饮食记录计算器"}
            {activeView === "history" && "历史饮食回看"}
            {activeView === "database" && "数据库信息"}
          </h1>
        </div>
      </header>

      {(message || error) && (
        <div className={error ? "notice error" : "notice"}>
          {error || message}
        </div>
      )}

      {activeView === "calculator" && (
        <>
      <section className="top-grid">
        <div className="panel target-panel">
          <div className="section-title">
            <Scale size={20} />
            <h2>总量目标</h2>
          </div>
          <div className="target-form">
            <LabeledInput
              label="体重 kg"
              value={targetDraft.weight_kg}
              disabled={!targetEditing}
              onChange={(value) => setTargetDraft((draft) => ({ ...draft, weight_kg: value }))}
            />
            <LabeledInput
              label="蛋白质 g/kg"
              value={targetDraft.protein_ratio}
              disabled={!targetEditing}
              onChange={(value) => setTargetDraft((draft) => ({ ...draft, protein_ratio: value }))}
            />
            <LabeledInput
              label="碳水 g/kg"
              value={targetDraft.carbs_ratio}
              disabled={!targetEditing}
              onChange={(value) => setTargetDraft((draft) => ({ ...draft, carbs_ratio: value }))}
            />
            <LabeledInput
              label="脂肪 g/kg"
              value={targetDraft.fat_ratio}
              disabled={!targetEditing}
              onChange={(value) => setTargetDraft((draft) => ({ ...draft, fat_ratio: value }))}
            />
          </div>
          <div className="macro-strip">
            <MacroCard label="蛋白质目标" value={currentTarget.protein} unit="g" />
            <MacroCard label="碳水目标" value={currentTarget.carbs} unit="g" />
            <MacroCard label="脂肪目标" value={currentTarget.fat} unit="g" />
            <MacroCard label="总热量目标" value={currentTarget.calories} unit="kcal" highlight />
          </div>
          <div className="target-actions">
            <button
              className="primary"
              onClick={onTargetButtonClick}
              disabled={!targetEditing && (target?.weekly_target_change_remaining ?? 0) <= 0}
            >
              <Save size={16} />
              {targetEditing ? "确认目标" : "修改目标"}
            </button>
            <span
              className={(target?.weekly_target_change_remaining ?? 0) <= 0 ? "target-tip exhausted" : "target-tip"}
              title={
                (target?.weekly_target_change_remaining ?? 0) <= 0
                  ? "本周修改次数已经用完请下周一0点之后再修改"
                  : "每周一到周日最多修改3次，温馨提示，每周只修改一次体重最有利减脂哦"
              }
            >
              <Info size={14} />
            </span>
          </div>
          {target && (
            <div className="target-meta">
              <p className="muted">上次确认：{target.updated_at}</p>
              <p className="muted">
                本周已修改 {target.weekly_target_change_used} 次，剩余 {target.weekly_target_change_remaining} 次
              </p>
            </div>
          )}
        </div>

        <div className="panel">
          <div className="section-title">
            <Flame size={20} />
            <h2>今日汇总</h2>
          </div>
          <div className="summary-grid">
            <MacroCard label="已吃蛋白质" value={summary?.consumed.protein ?? 0} unit="g" />
            <MacroCard label="已吃碳水" value={summary?.consumed.carbs ?? 0} unit="g" />
            <MacroCard label="已吃脂肪" value={summary?.consumed.fat ?? 0} unit="g" />
            <MacroCard label="已吃热量" value={summary?.consumed.calories ?? 0} unit="kcal" />
          </div>
          <div className="remaining-row">
            <span>还缺蛋白质 {fmt(summary?.remaining.protein ?? 0)}g</span>
            <span>还缺碳水 {fmt(summary?.remaining.carbs ?? 0)}g</span>
            <span>还缺脂肪 {fmt(summary?.remaining.fat ?? 0)}g</span>
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="section-title">
          <CalendarCheck size={20} />
          <h2>缺口换算</h2>
          <InfoHint label="缺口换算说明" text={conversionHelpText} />
        </div>
        <div className="conversion-grid">
          <ConversionGroup
            icon={<Soup size={18} />}
            title="碳水换算"
            items={summary?.carb_conversions ?? []}
          />
          <ConversionGroup
            icon={<Beef size={18} />}
            title="蛋白质换算"
            items={summary?.protein_conversions ?? []}
          />
          <ConversionGroup
            icon={<Egg size={18} />}
            title="脂肪换算"
            items={summary?.fat_conversions ?? []}
          />
        </div>
      </section>

      <section className="panel meals-section">
        <div className="section-title row-between">
          <div className="title-inline">
            <Wheat size={20} />
            <h2>每日摄入</h2>
          </div>
          <div className="add-meal">
            <input
              value={newMealName}
              placeholder="新餐次名称"
              onChange={(event) => setNewMealName(event.target.value)}
            />
            <button className="secondary accent-button" onClick={addMeal}>
              <Plus size={16} />
              新增餐
            </button>
          </div>
        </div>

        <div className="meal-list">
          {meals.map((meal) => (
            <MealPanel
              key={meal.id}
              meal={meal}
              foods={foods}
              drafts={drafts[meal.id] ?? []}
              onOpenFoods={refreshFoods}
              onAddDraft={() => addDraft(meal.id)}
              onUpdateDraft={(index, patch) => updateDraft(meal.id, index, patch)}
              onConfirmDraft={confirmDraft}
              onDeleteDraft={(index, draft) => deleteDraft(meal.id, index, draft)}
              onRenameMeal={(name) => renameMeal(meal.id, name)}
              onDeleteMeal={() => deleteMeal(meal.id, meal.name)}
            />
          ))}
        </div>
      </section>

      <section className="panel food-section">
        <div className="section-title row-between">
          <div className="title-inline">
            <Database size={20} />
            <h2>食物录入</h2>
          </div>
          <button
            className="secondary accent-button"
            onClick={() => {
              setEditingFoodId(null);
              setNewFood(emptyFood);
              setEnergyKj("");
              setShowFoodForm(true);
            }}
          >
            <Plus size={16} />
            录入新食物
          </button>
        </div>

        <div className="food-layout">
          <div>
            <h3>当前已经录入食物</h3>
            <div className="food-library-scroll">
              {foods.length === 0 && <span className="muted">还没有录入食物</span>}
              {groupedFoods.map((group) => (
                <div className="food-group" key={group.category}>
                  <div className="food-group-title">
                    <strong>{group.label}</strong>
                    <span>{group.items.length} 个</span>
                  </div>
                  <div className="food-chips">
                    {group.items.length === 0 && <span className="muted">暂无</span>}
                    {group.items.map((food) => (
                      <span className="chip food-chip" key={food.id} title={foodNutritionTitle(food)}>
                        <span className="food-chip-name">{food.name}</span>
                        <button
                          type="button"
                          className="chip-action"
                          title={`编辑${food.name}`}
                          aria-label={`编辑${food.name}`}
                          onClick={() => editFood(food)}
                        >
                          <Pencil size={12} />
                        </button>
                        <button
                          type="button"
                          className="chip-action destructive"
                          title={`移除${food.name}`}
                          aria-label={`移除${food.name}`}
                          onClick={() => deleteFood(food.id, food.name)}
                        >
                          <X size={13} />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="food-form-wrap">
            {showFoodForm ? (
              <div className="food-form">
                {editingFoodId !== null && <p className="form-note">正在编辑已录入食物</p>}
                <LabeledInput
                  label="食物名称"
                  value={newFood.name}
                  inputMode="text"
                  onChange={(value) => setNewFood((food) => ({ ...food, name: value }))}
                />
                <label className="field">
                  <span>食物分类</span>
                  <select
                    value={newFood.conversion_category}
                    onChange={(event) =>
                      setNewFood((food) => ({
                        ...food,
                        conversion_category: event.target.value as FoodDraft["conversion_category"],
                        gap_conversion_enabled:
                          event.target.value === "fiber_vitamin" ? false : food.gap_conversion_enabled
                      }))
                    }
                  >
                    <option value="carbs">碳水</option>
                    <option value="protein">蛋白质</option>
                    <option value="fat">脂肪</option>
                    <option value="fiber_vitamin">纤维素&维生素</option>
                  </select>
                </label>
                <label className="field">
                  <span className="field-label-with-tip">
                    是否计入缺口换算
                    <InfoHint label="是否计入缺口换算说明" text={gapToggleHelpText} />
                  </span>
                  <select
                    value={newFood.gap_conversion_enabled ? "yes" : "no"}
                    disabled={newFood.conversion_category === "fiber_vitamin"}
                    onChange={(event) =>
                      setNewFood((food) => ({
                        ...food,
                        gap_conversion_enabled: event.target.value === "yes"
                      }))
                    }
                  >
                    <option value="yes">是</option>
                    <option value="no">否</option>
                  </select>
                </label>
                <LabeledInput
                  label="每100克蛋白质"
                  value={newFood.protein_per_100g}
                  unit="克"
                  onChange={(value) =>
                    setNewFood((food) => ({ ...food, protein_per_100g: value }))
                  }
                />
                <LabeledInput
                  label="每100克碳水"
                  value={newFood.carbs_per_100g}
                  unit="克"
                  onChange={(value) =>
                    setNewFood((food) => ({ ...food, carbs_per_100g: value }))
                  }
                />
                <LabeledInput
                  label="每100克脂肪"
                  value={newFood.fat_per_100g}
                  unit="克"
                  onChange={(value) =>
                    setNewFood((food) => ({ ...food, fat_per_100g: value }))
                  }
                />
                <EnergyInput
                  value={newFood.calories_per_100g}
                  kjValue={energyKj}
                  onKjChange={setEnergyKj}
                  onApplyConversion={(kcal) =>
                    setNewFood((food) => ({ ...food, calories_per_100g: kcal }))
                  }
                  onChange={(value) =>
                    setNewFood((food) => ({ ...food, calories_per_100g: value }))
                  }
                />
                <button type="button" className="primary" onClick={saveFood}>
                  <Check size={16} />
                  {editingFoodId !== null ? "确认修改" : "确认录入"}
                </button>
              </div>
            ) : (
              <p className="muted">点击右上角按钮后填写食物营养数据。</p>
            )}
          </div>
        </div>
      </section>
        </>
      )}

      {activeView === "history" && (
        <HistoryView
          days={historyDays}
          selectedDate={historySelectedDate}
          startDate={historyStartDate}
          endDate={historyEndDate}
          onSelectDate={selectHistoryDate}
          onRefresh={resetHistory}
          onDeleteDay={deleteHistoryDay}
        />
      )}
      {activeView === "database" && (
        <DatabaseView
          tables={dbInfo}
          tableData={tableData}
          onRefresh={loadDatabaseInfo}
          onShowTableData={showTableData}
          onCloseTableData={() => setTableData(null)}
        />
      )}
      </main>
      {confirmRequest && (
        <ConfirmDialog
          request={confirmRequest}
          busy={confirmBusy}
          onCancel={() => setConfirmRequest(null)}
          onConfirm={confirmPendingAction}
        />
      )}
    </div>
  );
}

function ConfirmDialog({
  request,
  busy,
  onCancel,
  onConfirm
}: {
  request: ConfirmRequest;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}) {
  return (
    <div className="confirm-backdrop" role="presentation">
      <div className="confirm-modal" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
        <div>
          <p className="eyebrow">{request.step === 1 ? "确认操作" : "二次确认"}</p>
          <h2 id="confirm-title">{request.title}</h2>
          <p>{request.step === 1 ? request.message : request.secondMessage}</p>
        </div>
        <div className="confirm-actions">
          <button type="button" className="secondary" onClick={onCancel} disabled={busy}>
            取消
          </button>
          <button type="button" className="primary" onClick={onConfirm} disabled={busy}>
            {request.step === 1 ? "继续" : busy ? "处理中" : request.actionLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

function HistoryView({
  days,
  selectedDate,
  startDate,
  endDate,
  onSelectDate,
  onRefresh,
  onDeleteDay
}: {
  days: HistoryDay[];
  selectedDate: string;
  startDate: string;
  endDate: string;
  onSelectDate: (date: string) => Promise<void>;
  onRefresh: () => Promise<void>;
  onDeleteDay: (date: string) => void;
}) {
  return (
    <section className="panel">
      <div className="section-title row-between">
        <div className="title-inline">
          <ClipboardList size={20} />
          <h2>历史早中晚饮食数据</h2>
        </div>
        <div className="history-controls">
          <label className="field compact-field">
            <span>选择日期</span>
            <input type="date" value={selectedDate} onChange={(event) => onSelectDate(event.target.value)} />
          </label>
          <button className="secondary" onClick={onRefresh}>
            <RefreshCcw size={16} />
            刷新历史
          </button>
        </div>
      </div>
      <p className="muted history-range">当前范围：{startDate} 至 {endDate}</p>
      <div className="history-list">
        {days.length === 0 && <p className="muted">还没有历史饮食记录。</p>}
        {days.map((day) => (
          <article className="history-day" key={day.date}>
            <div className="history-head">
              <div>
                <h3>{day.date}</h3>
                <p className="muted">共 {day.meal_count} 餐</p>
              </div>
              <div className="history-head-actions">
                <div className="history-totals">
                  <span>蛋白 {fmt(day.totals.protein)}g</span>
                  <span>碳水 {fmt(day.totals.carbs)}g</span>
                  <span>脂肪 {fmt(day.totals.fat)}g</span>
                  <span>{fmt(day.totals.calories)}kcal</span>
                </div>
                <button
                  type="button"
                  className="icon-danger"
                  title={`移除${day.date}记录`}
                  aria-label={`移除${day.date}记录`}
                  onClick={() => onDeleteDay(day.date)}
                >
                  <X size={15} />
                </button>
              </div>
            </div>
            <div className="history-meals">
              {day.meals.map((meal) => (
                <div className="history-meal" key={meal.id}>
                  <div className="history-meal-title">
                    <strong>{meal.name}</strong>
                    <span title={meal.confirmed_at ?? undefined}>
                      {meal.confirmed_at ? `摄入时间：${mealTime(meal.confirmed_at)}` : "暂无摄入时间"}
                    </span>
                  </div>
                  {meal.items.length === 0 ? (
                    <p className="muted">该餐没有食物记录。</p>
                  ) : (
                    <div className="history-items">
                      {meal.items.map((item) => (
                        <div className="history-item" key={item.id}>
                          <strong>{item.food_name}</strong>
                          <span>{fmt(item.grams)}g</span>
                          <span>蛋白 {fmt(item.protein)}g</span>
                          <span>碳水 {fmt(item.carbs)}g</span>
                          <span>脂肪 {fmt(item.fat)}g</span>
                          <span>{fmt(item.calories)}kcal</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function DatabaseView({
  tables,
  tableData,
  onRefresh,
  onShowTableData,
  onCloseTableData
}: {
  tables: DbTableInfo[];
  tableData: DbTableData | null;
  onRefresh: () => Promise<void>;
  onShowTableData: (tableName: string, page?: number, pageSize?: number) => Promise<void>;
  onCloseTableData: () => void;
}) {
  return (
    <section className="panel">
      <div className="section-title row-between">
        <div className="title-inline">
          <TableProperties size={20} />
          <h2>当前 SQLite 数据库</h2>
        </div>
        <button className="secondary" onClick={onRefresh}>
          <RefreshCcw size={16} />
          刷新数据库信息
        </button>
      </div>
      <div className="db-grid">
        {tables.map((table) => (
          <article className="db-table" key={table.name}>
            <div className="db-table-head">
              <h3>{table.name}</h3>
              <button className="row-count-button" onClick={() => onShowTableData(table.name)}>
                {table.row_count} 行
              </button>
            </div>
            <table>
              <thead>
                <tr>
                  <th>字段</th>
                  <th>类型</th>
                  <th>必填</th>
                  <th>主键</th>
                </tr>
              </thead>
              <tbody>
                {table.columns.map((column) => (
                  <tr key={column.name}>
                    <td>{column.name}</td>
                    <td>{column.data_type || "-"}</td>
                    <td>{column.not_null ? "是" : "否"}</td>
                    <td>{column.primary_key ? "是" : "否"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </article>
        ))}
      </div>
      {tableData && (
        <TableDataModal
          tableData={tableData}
          onClose={onCloseTableData}
          onPageChange={(page) => onShowTableData(tableData.name, page, tableData.page_size)}
          onPageSizeChange={(pageSize) => onShowTableData(tableData.name, 1, pageSize)}
        />
      )}
    </section>
  );
}

function TableDataModal({
  tableData,
  onClose,
  onPageChange,
  onPageSizeChange
}: {
  tableData: DbTableData;
  onClose: () => void;
  onPageChange: (page: number) => Promise<void>;
  onPageSizeChange: (pageSize: number) => Promise<void>;
}) {
  return (
    <div className="confirm-backdrop" role="presentation">
      <div className="table-modal" role="dialog" aria-modal="true" aria-labelledby="table-modal-title">
        <div className="table-modal-head">
          <div>
            <p className="eyebrow">SQLite 表数据</p>
            <h2 id="table-modal-title">{tableData.name}</h2>
            <p className="muted">
              共 {tableData.total_rows} 行，第 {tableData.page} / {tableData.total_pages} 页
            </p>
          </div>
          <button type="button" className="icon-danger" aria-label="关闭表数据" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div className="table-scroll modal-table-scroll">
          <table>
            <thead>
              <tr>
                {tableData.columns.map((column) => (
                  <th key={column}>{column}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tableData.rows.length === 0 ? (
                <tr>
                  <td colSpan={Math.max(1, tableData.columns.length)}>当前表没有数据</td>
                </tr>
              ) : (
                tableData.rows.map((row, rowIndex) => (
                  <tr key={rowIndex}>
                    {row.map((value, cellIndex) => (
                      <td key={`${rowIndex}-${cellIndex}`}>{value ?? "NULL"}</td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="table-pagination">
          <button
            type="button"
            className="secondary"
            disabled={tableData.page <= 1}
            onClick={() => onPageChange(tableData.page - 1)}
          >
            上一页
          </button>
          <select
            aria-label="选择页码"
            value={tableData.page}
            onChange={(event) => onPageChange(Number(event.target.value))}
          >
            {Array.from({ length: tableData.total_pages }, (_, index) => index + 1).map((page) => (
              <option key={page} value={page}>
                第 {page} 页
              </option>
            ))}
          </select>
          <select
            aria-label="每页条数"
            value={tableData.page_size}
            onChange={(event) => onPageSizeChange(Number(event.target.value))}
          >
            <option value={20}>20 条/页</option>
            <option value={50}>50 条/页</option>
            <option value={100}>100 条/页</option>
          </select>
          <button
            type="button"
            className="secondary"
            disabled={tableData.page >= tableData.total_pages}
            onClick={() => onPageChange(tableData.page + 1)}
          >
            下一页
          </button>
        </div>
      </div>
    </div>
  );
}

function MealPanel({
  meal,
  foods,
  drafts,
  onOpenFoods,
  onAddDraft,
  onUpdateDraft,
  onConfirmDraft,
  onDeleteDraft,
  onRenameMeal,
  onDeleteMeal
}: {
  meal: Meal;
  foods: Food[];
  drafts: DraftItem[];
  onOpenFoods: () => Promise<void>;
  onAddDraft: () => void;
  onUpdateDraft: (index: number, patch: Partial<DraftItem>) => void;
  onConfirmDraft: (draft: DraftItem) => Promise<void>;
  onDeleteDraft: (index: number, draft: DraftItem) => void;
  onRenameMeal: (name: string) => Promise<void>;
  onDeleteMeal: () => void;
}) {
  const [openPickerIndex, setOpenPickerIndex] = useState<number | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [mealNameDraft, setMealNameDraft] = useState(meal.name);
  const foodGroups = useMemo(() => groupFoodsByCategory(foods), [foods]);
  const totals = meal.items.reduce(
    (sum, item) => ({
      protein: sum.protein + item.protein,
      carbs: sum.carbs + item.carbs,
      fat: sum.fat + item.fat,
      calories: sum.calories + item.calories
    }),
    { protein: 0, carbs: 0, fat: 0, calories: 0 }
  );

  async function toggleFoodPicker(index: number) {
    await onOpenFoods();
    setOpenPickerIndex((current) => (current === index ? null : index));
  }

  useEffect(() => {
    if (!renaming) {
      setMealNameDraft(meal.name);
    }
  }, [meal.name, renaming]);

  async function saveMealName() {
    const nextName = mealNameDraft.trim();
    if (!nextName) {
      setMealNameDraft(meal.name);
      setRenaming(false);
      return;
    }
    if (nextName !== meal.name) {
      await onRenameMeal(nextName);
    }
    setRenaming(false);
  }

  return (
    <article className="meal-card">
      <div className="meal-head">
        <div>
          <div className="meal-name-row">
            {renaming ? (
              <>
                <input
                  className="meal-name-input"
                  aria-label={`修改${meal.name}名称`}
                  value={mealNameDraft}
                  autoFocus
                  onChange={(event) => setMealNameDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      saveMealName();
                    }
                    if (event.key === "Escape") {
                      setMealNameDraft(meal.name);
                      setRenaming(false);
                    }
                  }}
                />
                <button type="button" className="icon-button soft" aria-label="保存餐次名称" onClick={saveMealName}>
                  <Check size={15} />
                </button>
              </>
            ) : (
              <>
                <h3>{meal.name}</h3>
                <button
                  type="button"
                  className="icon-button soft"
                  title={`修改${meal.name}名称`}
                  aria-label={`修改${meal.name}名称`}
                  onClick={() => setRenaming(true)}
                >
                  <Pencil size={13} />
                </button>
              </>
            )}
          </div>
          <p className="muted">食物确认后会直接计入今日统计</p>
        </div>
        <button
          type="button"
          className="icon-danger"
          title={`移除${meal.name}`}
          aria-label={`移除${meal.name}`}
          onClick={onDeleteMeal}
        >
          <X size={15} />
        </button>
      </div>

      <div className="item-list">
        {drafts.map((draft, index) => {
          const food = foods.find((item) => item.id === Number(draft.food_id));
          const grams = Number(draft.grams) || 0;
          const locked = draft.confirmed && !draft.editing;
          const computed = food
            ? {
                protein: (food.protein_per_100g * grams) / 100,
                carbs: (food.carbs_per_100g * grams) / 100,
                fat: (food.fat_per_100g * grams) / 100,
                calories: (food.calories_per_100g * grams) / 100
              }
            : null;
          return (
            <div className={locked ? "meal-item locked" : "meal-item"} key={`${draft.id ?? "new"}-${index}`}>
              <div className="food-picker-cell">
                <button
                  type="button"
                  className={food ? "food-select-trigger selected" : "food-select-trigger"}
                  disabled={locked}
                  aria-label={food ? `选择食物：${food.name}` : "选择食物"}
                  onClick={() => toggleFoodPicker(index)}
                >
                  <span>{food?.name ?? "选择食物"}</span>
                  <ChevronDown size={15} />
                </button>
                {openPickerIndex === index && !locked && (
                  <div className="food-picker-panel" role="dialog" aria-label="食物选择器">
                    {foods.length === 0 && <p className="muted">还没有录入食物，请先在下方食物录入模块添加。</p>}
                    {foodGroups.map((group) => (
                      <div className="food-picker-group" key={group.category}>
                        <div className="food-picker-group-title">
                          <strong>{group.label}</strong>
                          <span>{group.items.length} 个</span>
                        </div>
                        <div className="food-picker-options">
                          {group.items.length === 0 && <span className="muted">暂无</span>}
                          {group.items.map((item) => (
                            <button
                              type="button"
                              className={String(item.id) === draft.food_id ? "food-option selected" : "food-option"}
                              key={item.id}
                              title={foodNutritionTitle(item)}
                              onClick={() => {
                                onUpdateDraft(index, { food_id: String(item.id) });
                                setOpenPickerIndex(null);
                              }}
                            >
                              <strong>{item.name}</strong>
                              <span>{categoryLabel(item.conversion_category)}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <input
                value={draft.grams}
                disabled={locked}
                type="text"
                inputMode="decimal"
                pattern="[0-9]*[.]?[0-9]*"
                placeholder="克数"
                onBlur={() => {
                  if (draft.grams && draft.grams !== ".") {
                    onUpdateDraft(index, {
                      grams: String(Math.min(10000, Math.max(0, Number(draft.grams) || 0)))
                    });
                  }
                }}
                onChange={(event) => onUpdateDraft(index, { grams: sanitizeDecimal(event.target.value) })}
              />
              <div className="computed-line">
                {computed ? (
                  <>
                    <span>蛋白 {fmt(computed.protein)}g</span>
                    <span>碳水 {fmt(computed.carbs)}g</span>
                    <span>脂肪 {fmt(computed.fat)}g</span>
                    <span>{fmt(computed.calories)}kcal</span>
                  </>
                ) : (
                  <span className="muted">选择食物并输入克数后实时计算</span>
                )}
              </div>
              {locked ? (
                <button
                  type="button"
                  className="secondary compact"
                  onClick={() => onUpdateDraft(index, { editing: true })}
                >
                  <Edit3 size={15} />
                  修改
                </button>
              ) : (
                <button type="button" className="secondary compact" onClick={() => onConfirmDraft(draft)}>
                  <Check size={15} />
                  确认
                </button>
              )}
              <button
                type="button"
                className="icon-danger"
                title="移除食物记录"
                aria-label="移除食物记录"
                onClick={() => onDeleteDraft(index, draft)}
              >
                <X size={15} />
              </button>
            </div>
          );
        })}
      </div>

      <div className="meal-total">
        <span>本餐合计</span>
        <strong>蛋白 {fmt(totals.protein)}g</strong>
        <strong>碳水 {fmt(totals.carbs)}g</strong>
        <strong>脂肪 {fmt(totals.fat)}g</strong>
        <strong>{fmt(totals.calories)}kcal</strong>
        <button className="ghost accent-ghost" onClick={onAddDraft}>
          <Plus size={15} />
          添加食物
        </button>
      </div>
    </article>
  );
}

function ConversionGroup({
  icon,
  title,
  items
}: {
  icon: React.ReactNode;
  title: string;
  items: ConversionResult[];
}) {
  return (
    <div className="conversion-card">
      <div className="conversion-title">
        {icon}
        <h3>{title}</h3>
        <span>{items.length} 项</span>
      </div>
      <div className="conversion-list">
        {items.length === 0 && <p className="muted">还没有录入这个分类的换算食物。</p>}
        {items.map((item) => (
          <div className="conversion-row" key={item.food_name}>
            <span>{item.food_name}</span>
            {item.missing ? (
              <strong className="missing">未录入</strong>
            ) : (
              <strong>
                {integer(item.grams ?? 0)}g / {integer(item.calories ?? 0)}kcal
              </strong>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function InfoHint({ label, text }: { label: string; text: string }) {
  return (
    <button type="button" className="info-hint" aria-label={label} title={text}>
      <Info size={14} />
    </button>
  );
}

function LabeledInput({
  label,
  value,
  onChange,
  inputMode = "decimal",
  disabled = false,
  unit
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  inputMode?: "decimal" | "text";
  disabled?: boolean;
  unit?: string;
}) {
  const isNumber = inputMode === "decimal";
  const handleChange = (raw: string) => {
    onChange(isNumber ? sanitizeDecimal(raw) : raw);
  };
  const handleBlur = () => {
    if (!isNumber || value === "" || value === ".") {
      return;
    }
    const numericValue = Number(value);
    if (!Number.isFinite(numericValue)) {
      onChange("");
      return;
    }
    onChange(String(Math.min(10000, Math.max(0, numericValue))));
  };
  return (
    <label className="field">
      <span>{label}</span>
      <div className={unit ? "input-with-unit" : undefined}>
        <input
          value={value}
          type="text"
          disabled={disabled}
          inputMode={inputMode}
          pattern={isNumber ? "[0-9]*[.]?[0-9]*" : undefined}
          onBlur={handleBlur}
          onChange={(event) => handleChange(event.target.value)}
        />
        {unit && <span className="input-unit">{unit}</span>}
      </div>
    </label>
  );
}

function EnergyInput({
  value,
  kjValue,
  onKjChange,
  onApplyConversion,
  onChange
}: {
  value: string;
  kjValue: string;
  onKjChange: (value: string) => void;
  onApplyConversion: (value: string) => void;
  onChange: (value: string) => void;
}) {
  const kcalValue = kcalFromKj(kjValue);
  const canApply = kjValue !== "" && kjValue !== "." && Number.isFinite(Number(kjValue));
  return (
    <div className="field energy-field">
      <div className="energy-label-row">
        <label htmlFor="food-calories-input">每100克热量</label>
        <div className="energy-converter" aria-label="kJ 换算 kcal">
          <div className="energy-mini-input">
            <input
              id="energy-kj-input"
              aria-label="每100克热量 kJ"
              value={kjValue}
              type="text"
              inputMode="decimal"
              pattern="[0-9]*[.]?[0-9]*"
              onBlur={() => {
                if (kjValue && kjValue !== ".") {
                  onKjChange(String(Math.min(10000, Math.max(0, Number(kjValue) || 0))));
                }
              }}
              onChange={(event) => onKjChange(sanitizeDecimal(event.target.value))}
            />
            <span>kJ</span>
          </div>
          <span className="converter-word">换算</span>
          <output className="energy-result" aria-label="换算后的 kcal">
            {kcalValue}
            <span>kcal</span>
          </output>
          <button
            type="button"
            className="secondary compact"
            disabled={!canApply}
            onClick={() => onApplyConversion(kcalValue)}
          >
            确认换算
          </button>
        </div>
      </div>
      <div className="input-with-unit energy-kcal-input">
        <input
          id="food-calories-input"
          aria-label="每100克热量"
          value={value}
          type="text"
          inputMode="decimal"
          pattern="[0-9]*[.]?[0-9]*"
          onBlur={() => {
            if (value && value !== ".") {
              onChange(String(Math.min(10000, Math.max(0, Number(value) || 0))));
            }
          }}
          onChange={(event) => onChange(sanitizeDecimal(event.target.value))}
        />
        <span className="input-unit">kcal</span>
      </div>
    </div>
  );
}

function MacroCard({
  label,
  value,
  unit,
  highlight = false
}: {
  label: string;
  value: number;
  unit: string;
  highlight?: boolean;
}) {
  const valueText = fmt(value);
  return (
    <div className={highlight ? "macro-card highlight" : "macro-card"}>
      <span>{label}</span>
      <strong className="macro-value" title={`${label} ${valueText}${unit}`} aria-label={`${label} ${valueText}${unit}`}>
        <span className="macro-number">{valueText}</span>
        <small>{unit}</small>
      </strong>
    </div>
  );
}

function fmt(value: number) {
  return Number.isFinite(value) ? value.toFixed(1) : "0.0";
}

function integer(value: number) {
  return Number.isFinite(value) ? String(Math.round(value)) : "0";
}

function kcalFromKj(value: string) {
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue) || value === "" || value === ".") {
    return "0.0";
  }
  return (numericValue / 4.184).toFixed(1);
}

function categoryLabel(category: string) {
  if (category === "protein") return "蛋白质";
  if (category === "fat") return "脂肪";
  if (category === "fiber_vitamin") return "纤维素&维生素";
  return "碳水";
}

function groupFoodsByCategory(foods: Food[]) {
  const order: Array<Food["conversion_category"]> = ["protein", "carbs", "fat", "fiber_vitamin"];
  return order.map((category) => ({
    category,
    label: categoryLabel(category),
    items: foods
      .filter((food) => food.conversion_category === category)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.id - a.id)
  }));
}

function foodNutritionTitle(food: Food) {
  return `每100克：蛋白 ${integer(food.protein_per_100g)}克，碳水 ${integer(food.carbs_per_100g)}克，脂肪 ${integer(food.fat_per_100g)}克，热量 ${integer(food.calories_per_100g)}kcal`;
}

function nextSnackMealName(meals: Meal[]) {
  const usedCount = meals.filter((meal) => meal.name.startsWith("偷偷小吃")).length + 1;
  return `偷偷小吃${chineseCount(usedCount)}顿`;
}

function chineseCount(value: number) {
  const names = ["", "一", "两", "三", "四", "五", "六", "七", "八", "九", "十"];
  return names[value] ?? String(value);
}

function mealTime(value: string) {
  const timePart = value.includes(" ") ? value.split(" ")[1] : value;
  return timePart.slice(0, 5);
}

function defaultHistoryRange() {
  const end = new Date();
  const start = addDays(end, -6);
  return { startDate: formatDate(start), endDate: formatDate(end) };
}

function centeredHistoryRange(date: string) {
  const selected = parseDate(date);
  return {
    startDate: formatDate(addDays(selected, -2)),
    endDate: formatDate(addDays(selected, 4))
  };
}

function parseDate(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(date.getDate() + days);
  return next;
}

function formatDate(date: Date) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function assertRange(value: number, label: string, allowZero = true) {
  const min = allowZero ? 0 : Number.MIN_VALUE;
  if (!Number.isFinite(value) || value < min || value > 10000) {
    throw new Error(`${label}必须${allowZero ? "大于等于0" : "大于0"}，且不超过10000。`);
  }
}

function sanitizeDecimal(raw: string) {
  const cleaned = raw.replace(/[^\d.]/g, "");
  const firstDot = cleaned.indexOf(".");
  const normalized =
    firstDot === -1
      ? cleaned
      : `${cleaned.slice(0, firstDot + 1)}${cleaned.slice(firstDot + 1).replace(/\./g, "")}`;
  if (normalized === "" || normalized === ".") {
    return normalized;
  }
  const numericValue = Number(normalized);
  if (!Number.isFinite(numericValue)) {
    return "";
  }
  if (numericValue > 10000) {
    return "10000";
  }
  return normalized;
}
