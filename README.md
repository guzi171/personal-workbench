<div align="center">

# 个人工作台 · Personal Workbench

**Windows 本地优先的极简个人工作台：自动专注计时 · 随手记录 · 应用启动台 · 学习回顾**

[![Release](https://img.shields.io/github/v/release/guzi171/personal-workbench?style=flat-square&label=最新版本&color=2563eb)](https://github.com/guzi171/personal-workbench/releases/latest)
[![Platform](https://img.shields.io/badge/平台-Windows%2010%2F11-0f172a?style=flat-square)](https://github.com/guzi171/personal-workbench/releases/latest)
[![Stack](https://img.shields.io/badge/技术栈-Tauri%202%20%2B%20Rust%20%2B%20React%2018-14b8a6?style=flat-square)](#技术栈)
[![Local First](https://img.shields.io/badge/数据存储-纯本地%20%C2%B7%20离线可用-22c55e?style=flat-square)](#数据安全与跨机迁移)

<br />

<img src="docs/assets/preview-today.png" alt="个人工作台主界面（雾蓝浅色）" width="900" />

</div>

---

## 界面一览

| 墨黑深色模式 | 回顾页（实时趋势 · 内容分布 · 热力图） |
| :---: | :---: |
| ![今天页-深色](docs/assets/preview-today-dark.png) | ![回顾页](docs/assets/preview-review.png) |

| 记录页（关键词搜索 · 置顶） |
| :---: |
| <img src="docs/assets/preview-notes.png" alt="记录页" width="760" /> |

> 内置 **雾蓝 / 墨黑 / 暖沙 / 松林 / 暮紫** 五套主题，遵循极简去重设计，支持流体侧栏切换动效、无边框拖动、侧栏收起与全局命令面板（`Ctrl + K`）。

---

## 核心功能

- **自动计时 & 专注计时**：支持「自动计时」（操作电脑自动开始、5 分钟无操作自动暂停并扣除空闲、每天 24:00 自动结束并保存当日记录）、「正计时」与「倒计时」（15 / 25 / 45 / 60 分钟预设及 1–1440 分钟自定义）；正在进行的专注时长**实时计入**今日、本周目标与回顾统计，支持沉浸模式及计时中随时切换/拆分学习内容。
- **任务栏迷你计时器**：常驻任务栏左下角（全屏游戏/视频自动隐藏），支持原生右键快捷菜单（暂停/继续、结束保存、切换计时模式与预设时长）。
- **随手记录**：支持新建、编辑、删除、置顶与关键词实时搜索，`Ctrl + Enter` 快捷保存，切页自动保留草稿。
- **应用启动台**：自动扫描桌面与开始菜单快捷方式、按需提取 256×256 高清图标、支持拼音/首字母搜索、分类拖拽排序、运行状态绿点指示与桌面图标一键显隐。
- **学习回顾**：支持按今天 / 7 天 / 30 天 / 90 天 / 1 年 / 全部 / 自定义区间统计合计、日均、连续天数、每日趋势柱图、各学习内容耗时占比分布与 53 周专注热力图。
- **一键在线更新**：内置 GitHub Releases 检查与一键升级，自动识别便携版与安装版、强制 SHA256 校验，计时未结束时自动保护不中断。

---

## 下载与一键更新

前往 [Releases 页面](https://github.com/guzi171/personal-workbench/releases/latest) 下载：

| 发行版本 | 文件名 | 适用场景 |
| :--- | :--- | :--- |
| **便携版**（推荐） | `personal-workbench-portable.exe` | 单文件即开即用，无需管理员权限，适合公司电脑与 U 盘携带 |
| **安装版** | `personal-workbench-setup.exe` | 标准 Windows NSIS 安装向导 |

从 `v1.17` 起，打开软件「**设置 → 版本与更新**」点击 **「检查更新 → 一键更新」** 即可自动完成下载、SHA256 校验与替换重启，升级不会影响任何本地数据。

---

## 数据安全与跨机迁移

- 所有数据本地原子写盘并自动维护 `.bak` 备份，位于 `%APPDATA%\com.studyboard.desktop`。
- 计时运行中每 5 秒写入轻量快照 `timer-state.json`，异常关机或重启升级后自动恢复已计时间。
- 换电脑或在家里/公司间同步时，可在「**设置 → 数据 → 导出全量备份**」一键导出包含学习记录、笔记、目标与启动器分类条目的单文件 JSON，在另一台电脑点击「**恢复 JSON 备份**」即可自动识别恢复。

---

## 技术栈

- **前端**：React 18 + TypeScript + Vite 5 + lucide-react + 自绘 SVG 图表
- **桌面壳与后端**：Tauri 2 + Rust + Windows Native API（托盘、全局快捷键、Shell 图标提取、空闲检测）

## 本地开发与发布

源码位于 [`学习看板-Rust/源码`](学习看板-Rust/源码)。

```bash
cd 学习看板-Rust/源码
npm install
npm run typecheck
npm test
npm run test:rust
npm run desktop:build
```

打包并同步本地产物后，一键发布到 GitHub Releases（自动计算 SHA256 并生成 `latest.json`）：

```bash
cd 学习看板-Rust/源码
npm run publish:release -- --notes "本次更新说明"
```
