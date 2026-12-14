# 个人工作台（Personal Workbench）

Windows 本地优先的个人工作台，基于 **React 18 + TypeScript + Vite 5 + Tauri 2 + Rust** 构建，将专注计时、随手记录、应用快捷启动与学习回顾整合在一个轻量桌面窗口中。

## 核心功能

- **专注计时**：支持正计时与自定义倒计时（1–1440 分钟）、任务栏迷你计时器（含原生右键菜单与全屏自动隐藏）、系统空闲自动暂停、计时中随时切换/拆分学习内容。
- **随手记录**：支持新建、编辑、删除、置顶与关键词实时搜索，`Ctrl + Enter` 快捷保存。
- **应用启动台**：自动扫描桌面与开始菜单快捷方式、提取高清图标、支持拼音/首字母搜索、分类管理与拖拽排序、运行状态实时指示、桌面图标一键显示/隐藏。
- **学习回顾**：按日/周/月/年/自定义区间统计合计、日均、连续天数、每日趋势柱图、各学习内容耗时占比分布、年度热力图与明细表。
- **本地安全与跨机迁移**：所有数据本地原子写盘并自动备份至 `%APPDATA%\com.studyboard.desktop`，支持导出学习备份或全量备份（含启动器分类与条目）并在新电脑一键恢复。
- **一键在线更新**：内置 GitHub Releases 检查与一键更新，自动识别便携版与 NSIS 安装版，下载后强制 SHA256 校验，计时未结束时自动保护不中断。

## 下载与更新

前往 [Releases 页面](https://github.com/guzi171/personal-workbench/releases/latest) 下载：

- **便携版**：`personal-workbench-portable.exe`（单文件即开即用，无需管理员权限）
- **安装版**：`personal-workbench-setup.exe`（Windows NSIS 安装向导）

从 `v1.17` 起，可在软件「设置 → 版本与更新」中点击「检查更新 → 一键更新」自动升级，不会影响本地数据。

## 本地开发与构建

源码位于 [`学习看板-Rust/源码`](学习看板-Rust/源码)。

```bash
cd 学习看板-Rust/源码
npm install
npm run typecheck
npm test
npm run test:rust
npm run desktop:build
```

## 发布到 GitHub Releases

打包并同步产物后，执行以下命令自动计算 SHA256、生成 `latest.json` 并发布 Release：

```bash
cd 学习看板-Rust/源码
npm run publish:release -- --notes "本次更新说明"
```
