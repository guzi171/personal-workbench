# 专注软件 / 个人工作台

Windows 本地优先的个人工作台：React 18 + TypeScript + Vite 5 + Tauri 2 + Rust。
源码目录：`学习看板-Rust/源码`。

## 常用命令

```bash
cd 学习看板-Rust/源码
npm run typecheck
npm test
npm run test:rust
npm run desktop:build
```

打包产物：

- `src-tauri/target/release/study-board.exe`
- `src-tauri/target/release/bundle/nsis/个人工作台_1.17.0_x64-setup.exe`
- 发布时同步到根目录 `个人工作台.exe` 和 `安装包/个人工作台_1.17.0_x64-setup.exe`，保留旧版并校验版本和哈希。
- 远端发布仓库：`https://github.com/guzi171/personal-workbench`（可执行 `npm run publish:release -- --notes "..."` 一键生成 `latest.json` 并发布到 GitHub Releases）。
- Git 提交规范：遵循 Conventional Commits（`feat:` / `fix:` / `docs:` / `refactor:` / `chore:`），提交信息清晰准确。
- 本地更新与计时续跑：每次发版同步根目录 `个人工作台.exe` 后，**直接平滑重启本地软件切换到新版本**；重启前等待 `timer-state.json` 写入最新快照以保留当前已计时间，重启后核对 `logs/app.log` 中的新版本号及计时恢复状态，确保计时可无缝续跑。
- 常规更新按 `v1.1`、`v1.2` 等递增，`v1.9999` 也允许，不因位数进位；仅大版本更新或重构才升 `v2.0`。界面显示 `v1.N`，npm、Cargo、Tauri、锁文件和安装包使用 `1.N.0`。

<!-- codex-project-memory:start -->
## 项目记忆

本项目使用 `.project-memory/` 保存长期项目记忆。

开始有实质影响的开发任务前：
- 先读取 `.project-memory/索引.md` 和 `.project-memory/当前状态.md`；
- 再根据当前任务按需读取相关记忆；
- 不要默认读取全部历史日志。

任务完成后：
- 只沉淀未来仍有价值的信息；
- 状态变化时更新当前状态；
- 有明显工程进展时更新项目日志；
- 允许根据项目复杂度自行拆分、合并、重命名和整理记忆结构；
- 结构变化后同步更新索引。

当前用户指令和当前源码/配置/验证结果优先于项目记忆；发现旧记忆过期时应修正。
<!-- codex-project-memory:end -->
