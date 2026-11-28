# TASK-004：实施计划

原开发基线：d25644d；集成修正已合入最终 main 564f08ef6b308d3d58e452ac7c9001b4bafe1f05，最终基线／HEAD 见 PR #6。分支／worktree：`feat/task-004-folder-relocation` / `/home/lzq/projects/slipsmd@task-004`。

## 实施步骤

| 步骤 | 模块与产物 | 对应 AC | 验证方式 |
| --- | --- | --- | --- |
| 1 | 建立 `TASK-004` 分支与 worktree，编写 `spec.md`、`plan.md`、`progress.md` | — | `npm run typecheck && npm test` |
| 2 | 在 `src/main/relocation.ts` 实现 `folderMoveTarget` 与子目录前缀替换辅助函数，补充路径边界单元测试 | AC-1 | `npm test` |
| 3 | 在 `src/main/documents.ts` 实现 `DocumentStore.relocateFolder`，以结构屏障等待在途文件操作并阻止新增会话／创建穿透，稳定会话检查与迁移；Linux C 工具 renameat2(NOREPLACE)、Windows 固定 PowerShell/.NET 无替换 API 桥，失败不降级；补真实工具、占位竞态与会话门控测试 | AC-1、AC-2 | `npm test` |
| 4 | 在 `src/shared/types.ts`、`src/preload/index.ts`、`src/main/index.ts` 接入 moveFolder / folderRelocated；迁移目录／子目录工作区 root、重建监听并释放旧索引，更新授权、快捷方式与最近根，共享严格目录前缀映射 | AC-3 | `npm run typecheck && npm run build` |
| 5 | 在 `src/renderer/src/components/FileTree.vue`、`src/renderer/src/App.vue`、`src/renderer/src/style.css` 增加文件夹重命名／移动按钮与对话框支持，映射全部历史／位置缓存／待导航／创建位置及文件树，不能仅依赖活动会话 | AC-1、AC-3 | `npm run typecheck && npm run build` |
| 6 | 新增 `scripts/folder-relocation-smoke.mjs` 并加入 `scripts/desktop.mjs`，运行完整格式、类型、单元、构建与桌面集成检查；提交 PR 并由独立审核者审核 | AC-4 | `npm run format:check && npm run typecheck && npm test && npm run build && npm run test:desktop` |

## 并行边界

- **负责文件**：`docs/tasks/TASK-004/*`、`src/main/relocation.ts`、`src/main/documents.ts`、`src/main/index.ts`、`src/preload/index.ts`、`src/shared/types.ts`、`src/renderer/src/components/FileTree.vue`、`src/renderer/src/App.vue`、`src/renderer/src/style.css`、`test/relocation.test.ts`、`scripts/folder-relocation-smoke.mjs`、`scripts/desktop.mjs`。
- **修正新增范围（协调者授权）**：native/rename-folder.c、scripts/build-native.mjs、src/main/folder-rename.ts、src/shared/folder-paths.ts、positions 缓存／测试、EditorPane dirty 文本交接、真实 native 测试、package.json、electron-builder.yml 与 README。
- **禁止改动**：不修改 `docs/progress.md`（合入 `main` 后由协调者更新），不修改 `TASK-002` 产物。

## 验证与交付

- 必跑命令：
  - `npm run format:check`
  - `npm run typecheck`
  - `npm test`
  - `npm run build`
  - `npm run test:desktop`（在可用图形环境中运行真实 Electron 验证，并记录本地环境与 CI 边界）

Linux 构建依赖系统 C 编译器 cc；dev/test/build 编译 helper，Linux extraResources 打包到 resources/native，主进程传入可信绝对工具路径。Linux 不使用 shell。Windows 只运行打包的可信固定程序 EncodedCommand，用户路径仅由 stdin JSON 传递；不查找第三方 mv/脚本、不执行用户命令、不接受 renderer 指定工具。Linux 打包后运行全部桌面检查（本轮扩为十组），确认工具从资源目录加载。

修正补充：共享目录映射按规范绝对路径格式区分 POSIX / 与 Windows drive/UNC 分隔符，不能把 Linux 文件名中的反斜杠当边界。完整文件／目录创建及移动 IPC 排序覆盖授权到 post-state 更新；EditorPane 的本地 dirty 文本通过新路径暂存 Promise 交接，冻结输入直至交接完成，保存与自动保存都等待该 Promise。桌面门控实测覆盖旧路径 stage 失败、立即 Ctrl+S、新 draft 失败／显式重试、只读拒绝和 owner 关闭后的镜像接管。

新增受影响边界：src/main/workspace-watcher.ts 等待 ready/error/关闭；完整结构队列覆盖 openFolder/openPin/openWindow 及菜单／second-instance／activate 建窗，内部 createWindow 避免嵌套入队。DocumentStore 图片 lease 与 beginImage/uploadImage/endImage IPC 覆盖 FileReader 到 URL stage；主进程保留 PicGo 原图直到 ACK。新增 image-leases、workspace-watcher、desktop-fixture 单元，以及 folder-image-smoke / folder-workspace-smoke；既有 folder 冒烟使用确认进程退出的临时目录清理。

## 回退

- 本任务不改变 Markdown 文件格式或设置结构（仅更新已移动目录对应的快捷方式路径）。如发现异常，可直接回退本 PR；移动失败时源目录保持原位且不覆盖目标。
