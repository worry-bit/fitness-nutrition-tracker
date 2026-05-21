# 架构说明

## 设计目标

这个项目不是一次性网页 Demo，而是一个可以继续演进、可以打包发给朋友使用的本地桌面工具。核心设计目标有三个：

1. 数据本地化：用户的饮食、体重和目标记录只保存在自己的电脑。
2. 功能可演进：后续可以继续加历史统计、体重曲线、导入导出、安装包和应用市场发布。
3. 分发简单：应用本体包含前端界面、Rust 后端和 SQLite 初始化逻辑，安装者不需要单独下载数据库或后端服务。

## 总体架构

```mermaid
flowchart TB
  subgraph App["Tauri 桌面应用"]
    React["React 前端界面"]
    Commands["Tauri Commands"]
    Rust["Rust 业务逻辑"]
    Seed["default_foods.json"]
  end

  React --> Commands
  Commands --> Rust
  Rust --> SQLite["SQLite 本地数据库"]
  Rust --> Seed
```

## 为什么这样设计

### React

React 负责所有用户交互，包括目标录入、每日摄入、历史回看、数据库信息弹窗和食物库管理。前端做实时计算展示，用户输入克数后能马上看到蛋白质、碳水、脂肪和热量。

### Tauri

Tauri 负责桌面壳和命令桥接。相比把项目做成纯网页，Tauri 更适合分发给普通用户，因为最终产物是一个桌面应用。

### Rust

Rust 负责数据库初始化、数据校验、目标修改次数限制、缺口换算、历史查询和表数据分页。把这些逻辑放在后端可以避免浏览器端状态丢失，也方便写单元测试。

### SQLite

SQLite 是本地单文件数据库，适合这类个人工具。它不需要远程服务器，也不需要用户单独安装数据库服务。

### default_foods.json

预制食物以 JSON 文件随应用打包。首次启动或版本更新时，后端会检查数据库并补充缺失预制食物；如果用户已经修改或删除过某个预制食物，不会被覆盖。

## 数据流

```mermaid
sequenceDiagram
  participant U as 用户
  participant R as React
  participant T as Tauri Command
  participant B as Rust
  participant D as SQLite

  U->>R: 选择食物并输入克数
  R->>R: 实时计算当前条目营养
  U->>R: 点击确认
  R->>T: upsert_meal_item
  T->>B: 调用 Rust 命令
  B->>D: 写入 meal_items
  B->>D: 更新 meals.confirmed_at
  B-->>R: 返回今日餐次
  R->>T: get_today_summary
  B->>D: 汇总今日已确认条目
  B-->>R: 返回目标、已吃、剩余、缺口换算
```

## 核心数据表

| 表 | 作用 |
| --- | --- |
| `foods` | 食物库，包含营养值、分类、预制来源和是否参与缺口换算 |
| `meals` | 每日餐次，包含日期、餐名、确认状态和摄入时间 |
| `meal_items` | 餐内食物条目，包含食物、克数和计算后的营养值 |
| `macro_targets` | 当前目标体重和三大营养素比例 |
| `target_change_logs` | 每周目标修改次数记录 |
| `weight_logs` | 体重历史记录，为后续曲线功能保留 |

## 关键边界

- 前端负责交互体验和实时预览。
- 后端负责持久化、校验和跨页面一致性。
- 数据库只保存用户本机数据。
- 预制食物不是个人数据，随应用包发布。

## 后续扩展方向

- 体重曲线：读取 `weight_logs` 绘制变化趋势。
- 历史统计：按周、月汇总宏量营养素和热量。
- 导入导出：导出食物库或历史数据，方便换电脑。
- 应用分发：增加 Apple Developer ID 签名、公证和 GitHub Release 自动化。
