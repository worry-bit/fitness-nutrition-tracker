# 健身饮食记录计算器

[English](./README.en.md) | 中文

一款面向健身、减脂和日常饮食管理的本地桌面工具。它用体重和营养素比例计算每日目标，记录每餐实际摄入，并把今日剩余蛋白质、碳水、脂肪换算成需要补充多少克具体食物。

![计算器界面](./docs/screenshots/calculator.png)

## 项目亮点

- 本地优先：每台电脑独立保存数据，不需要账号，不上传饮食、体重或食物库。
- 桌面应用：基于 Tauri 打包为 macOS `.app`，后续可继续扩展 Windows 打包。
- SQLite 持久化：食物库、餐次记录、体重记录、目标修改记录都写入本机数据库。
- 预制食物库：首次启动自动导入常见单一食物；后续版本只补新增预制食物，不覆盖用户改过的数据。
- 每日摄入：默认“第一餐”“第二餐”，支持新增餐、改餐名、删除餐次、添加多条食物记录。
- 缺口换算：可按食物分类和“是否计入缺口换算”控制哪些食物出现在换算列表里。
- 历史回看：按最近 7 天或选中日期窗口查看历史饮食，每天可硬删除。
- 数据库查看：内置 SQLite 表结构和分页数据弹窗，方便检查当前本地数据。

## 下载方式

正式分发建议使用 GitHub Releases：

- 下载地址：<https://github.com/worry-bit/fitness-nutrition-tracker/releases>
- macOS 用户下载 `.zip` 后解压，打开 `健身饮食记录计算器.app`。
- 如果 macOS 提示来自未认证开发者，需要在“系统设置 -> 隐私与安全性”中允许运行。后续如要面向大众分发，应做 Apple Developer ID 签名和 notarization。

本地构建产物位于：

```text
src-tauri/target/release/bundle/macos/健身饮食记录计算器.app
```

## 隐私说明

本项目没有云端账号、远程服务器或同步服务。默认数据存储在用户本机应用数据目录的 SQLite 文件中：

```text
~/Library/Application Support/com.wangrui.fitness-nutrition-tracker/nutrition.sqlite3
```

应用包中只内置预制食物参考数据，不内置任何个人饮食记录、体重记录或历史摄入记录。

## 功能板块

### 当前计算器

- 设置体重、蛋白质/碳水/脂肪 `g/kg` 比例。
- 计算蛋白质、碳水、脂肪和总热量目标。
- 每周一到周日最多修改 3 次目标，完全相同的重复确认不占次数。
- 展示今日已吃、今日还缺、缺口换算。

### 每日摄入

- 默认两餐：第一餐、第二餐。
- 支持新增餐，默认命名为“偷偷小吃一顿”“偷偷小吃两顿”等。
- 每餐可修改名称、删除餐次、添加多个食物条目。
- 食物确认后写入 SQLite 并置灰锁定，点击“修改”后可重新编辑并更新数据库。

### 食物录入

- 当前已经录入食物按分类展示：蛋白质、碳水、脂肪、纤维素&维生素。
- 每个食物可编辑、删除；鼠标悬停可查看每 100 克营养信息。
- 食物分类和是否计入缺口换算分开控制。
- 热量支持 `kJ -> kcal` 小换算器。

### 历史饮食

- 默认展示最近 7 天。
- 日历选择某天后展示“前 2 天 + 当天 + 后 4 天”的 7 天窗口。
- 每天展示当天吃了哪些食物、每个食物营养素和热量、每餐摄入时间。

### 数据库信息

- 展示当前 SQLite 里有哪些表、每张表有多少行。
- 点击行数按钮打开分页弹窗，查看当前表全部数据。

## 技术架构

```mermaid
flowchart LR
  User["用户"] --> UI["React 前端"]
  UI --> Tauri["Tauri Command API"]
  Tauri --> Rust["Rust 后端逻辑"]
  Rust --> SQLite["SQLite 本地数据库"]
  Rust --> Seed["default_foods.json 预制食物"]

  subgraph Desktop["桌面应用"]
    UI
    Tauri
    Rust
  end
```

更完整的架构说明见：[中文架构文档](./docs/architecture/ARCHITECTURE.zh-CN.md)。

## 开发运行

```bash
npm install
npm run dev -- --host 127.0.0.1
```

浏览器开发模式会使用 localStorage 作为调试回退存储；Tauri 桌面模式使用 SQLite。

## 桌面构建

```bash
npm run tauri:build
```

常用验证命令：

```bash
npm test
cargo test --manifest-path src-tauri/Cargo.toml
npm run build
cargo check --manifest-path src-tauri/Cargo.toml
npm run tauri:build
```

## 项目笔记

- [设计与实现笔记](./docs/NOTES.zh-CN.md)
- [Architecture in English](./docs/architecture/ARCHITECTURE.en.md)

## 路线图

- 体重曲线图。
- 历史饮食统计周报。
- 食物库导入导出。
- macOS 签名、公证和更标准的安装包。
- Windows 打包适配。

## 许可

MIT License. See [LICENSE](./LICENSE).
