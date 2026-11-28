# TASK-004：进度与交接

- 负责人：原实现 agent；本轮修正由 coordinator 分配的 folder_safety_diagnosis agent 唯一写入。最终独立审核另行分配，修正者不审核自己的实现。
- 状态：Review（待最终 HEAD 独立审核与两平台 CI，未合并）。
- 分支／worktree：feat/task-004-folder-relocation / /home/lzq/projects/slipsmd@task-004。
- 原实现 HEAD：4afa87c962fb6de9febcc9c9174a6a0168c31be2；原基线 d25644d，本轮已合入 main b8bf2df。最终提交／审核 SHA 记录在 [PR #6](https://github.com/liuzhouquan/slipsmd/pull/6)，避免写入 SHA 本身改变被审核内容。

## 实现与修正

原实现提供目录按钮、工作区路径校验、DocumentStore 移动、活动视图和固定入口同步。独立初审确认普通 POSIX rename 存在空目标竞态，新增 open 可穿透目录锁，关闭窗口可能复活会话，目录／子目录工作区根及已关闭笔记历史／位置未同步。三个真实文件回归先在旧实现失败，再完成以下修正：

- Linux 通过本项目小型 C 工具执行 renameat2(RENAME_NOREPLACE)，Windows 使用系统目录移动；工具缺失／不支持失败关闭，不调用 shell，不回退普通 POSIX rename。dev/test/build 编译工具，Linux 安装包包含资源，README 写明构建依赖与平台边界。
- DocumentStore 结构屏障等待已登记的文件操作结束，再捕获会话并校验／移动；新增 open/create/stage/save/append 等排队，普通逐文件队列和有序多锁保留。已关闭 owner 不能被 pending open 或目录迁移复活。
- 严格目录前缀映射保留大小写与边界；更新所有窗口授权、initial、root/watcher/index、最近工作区和 pins；前端映射全部历史、位置缓存与待导航，不只处理活动文档。
- 修复 Windows 冒烟路径选择器的反斜杠转义；严格前缀按 POSIX / 与 Windows drive/UNC 格式区分，Linux literal 反斜杠兄弟不能越过授权根。增加真实 sibling 文件回归。
- 完整文件／目录移动 IPC 共用顺序队列，覆盖所有授权和 post-state 更新。EditorPane 的 late dirty 文本在新路径立即暂存并将 Promise 交给新视图，交接期间冻结输入，立即保存等待同一暂存、成功后自动保存；失败保留文本与可见错误，显式保存可重试。关闭 owner 仍通知镜像新路径，但不复活会话。

## 已执行验证

- npm run format:check、npm run typecheck、npm test（16 文件、127 项）、npm run build：通过。
- 新增真实 Linux helper 检查：文件／空与非空目录／符号链接不覆盖、并发目标抢占仅一方成功、缺失组件不降级；目录回归含占位、新增 open/create、在途源／目标 open、窗口关闭、dirty／草稿／外部冲突、字节保真。
- 独立 Xvfb :97 上，初轮八组源码与八组 Linux 打包后桌面通过。后续新增 dirty-handoff 后，最终关键 folder-relocation-smoke.mjs 已通过：真实门控旧路径 stage 失败、pending 新路径 stage 时立即 Ctrl+S、只读拒绝、自动保存、新 draft 故障保留文本与显式重试、owner 关闭后镜像接管，以及目录／子目录 root、watcher/index、关闭历史／位置与 pin 重启。新增 handoff 的最终打包后检查由下述门槛记录，不将初轮当最终证据。
- 原 Windows CI 46138719911 精确失败在 folder-relocation-smoke.mjs:89，未转义路径选择器超时；不是阅读位置 Issue #8。修正后的 Windows 实际结果必须以新 HEAD CI 为准，本地 Linux 不冒充 Windows／IME 验证。

## 后续门槛

完成 Linux 打包后八组桌面检查并记录结果；协调者 PR #3 已合并，最终提交前同步最新 main，必要时重验。提交修正后由协调者安排其他独立 agent 审核完整最终差异，再 push 触发 Windows / Ubuntu 必需 CI；未获最终通过前不能合并或称为 Done。真实引用回写与撤回仍未实现。

本轮没有修改 TASK-002 基准；协调者授权最终合入 main 后仅补齐总进度 TASK-004 行的实际 PR 状态说明／文档链接，不能提前写 Done。package.json 的 native 钩子需要与其 benchmark:ui 条目同时保留。每个工作树单写入者，不清理其他 agent 的输出或显示。
