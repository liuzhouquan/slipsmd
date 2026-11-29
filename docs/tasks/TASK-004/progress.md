# TASK-004：进度与交接

- 负责人：原实现 agent；本轮修正由 coordinator 分配的 folder_safety_diagnosis agent 唯一写入。最终独立审核另行分配，修正者不审核自己的实现。
- 状态：Review；未合并，不提前写 Done。实际 HEAD／审核／CI 以 [PR #6](https://github.com/liuzhouquan/slipsmd/pull/6) 为准。
- 分支／worktree：feat/task-004-folder-relocation / /home/lzq/projects/slipsmd@task-004。
- 原实现 4afa87c、前轮候选 4260f30；已合入最终 main 564f08ef6b308d3d58e452ac7c9001b4bafe1f05（含 PR #3、#7）。本轮修正尚未 push，由协调者接手新 HEAD 的独立审核／CI／集成。

## 当前实现

- Linux 小型 C 工具执行 renameat2(RENAME_NOREPLACE)；Windows 固定打包 PowerShell 程序以 EncodedCommand 调用 .NET Framework Directory.Move（最终 Win32 MoveFile）。路径只走 stdin UTF-8 JSON，不拼接用户命令，不改变执行策略，不回退 Node fs.rename。Windows 桥有进程截止时间，异常退出只核对源／目标身份确认已完成状态，不再次移动。Windows 组件缺失／策略拒绝失败关闭；本机 Linux 无法代替真实 Windows 验证。
- DocumentStore 结构屏障等待已登记文件操作，目录移动期间新增 open/create/stage/save/append 等排队；普通逐文件队列／有序多锁保留。owner 关闭不复活会话，但存活镜像仍收到新路径通知。
- FileReader／占位符开始前申请文档 owner 图片 lease，覆盖 IO、URL 替换与 stage 完成；文件／目录移动拒绝受影响 lease，即使占位符已自动保存为 clean。owner 关闭清理未发 IO 的 lease，已发 IO 的保留至 finally。PicGo 原图等待实际 URL stage ACK 后才清理；失败或 owner 消失保留原图。
- 严格目录前缀映射保留身份与边界，Linux literal 反斜杠兄弟不能越权。Windows 目标会话／lease／草稿采用大小写保守拒绝；source case-fold 属于范围但 strict 不属的会话／lease／草稿拒绝并提示重新打开，不合并身份。
- 完整结构队列覆盖创建、移动、工作区切换和建窗，防止 post-state await 交错。迁移所有窗口 allowed/initial/root/watcher/index、最近工作区、pins、全部历史与位置缓存。late dirty 文本通过新路径 stage Promise 交接，立即保存等待交接，失败保文并允许显式重试。
- watcher 等待 ready/error/关闭；目录已移动后的早期监听失败返回准确 warning，ready 后失败发送“文件夹已移动”的 warning 事件；失败 watcher 关闭。普通切根失败恢复旧 root，建窗失败清理未加载窗口。
- folder 冒烟初始化放入 try/finally；共用本任务 desktop-fixture 工具，关闭超时会结束自己启动的进程并等待退出，无法确认退出时保留临时目录。未修改 TASK-002 基准或 TASK-005 Blocked 记录。

## 本轮缺陷与红绿证据

Windows CI 46167220256 证明前轮 fs.rename 假设错误，原 occupied-target 断言保留并拆为 empty/nonempty/file/alias 独立子项，便于新 CI 定位。真实 Windows API 桥仍待新 HEAD CI，不将本地 Linux 结果作为 Windows 通过。

- 旧 4260f30 构建上，FileReader gate 期间已保存 clean 占位符，第二窗口目录移动错误成功；/tmp/slipsmd-task004-images-red.log。新构建相同场景拒绝移动，慢 PicGo、URL stage gate、原图 ACK 后清理、完成后正常移动全部通过；images-green.log。
- 旧构建上，移动等待旧 watcher.close 时切根，出现 Other 与 Target 两个活 watcher；/tmp/slipsmd-task004-workspace-red.log。新构建只保留用户选中的 Other，ready 前 EACCES 与 ready 后 ENOSPC 均准确报告“目录已移动”；workspace-green.log。
- 实际 Linux chmod(0) watcher 异步 EACCES 单元通过；另有关闭取消、真实子进程退出后清理、无进程初始化失败清理和图片 lease owner／inflight／abandon 检查。

## 验证范围

- 本地 format:check、typecheck、全量单元：19 文件，138 项通过；最后两个 Windows case 边界回归在 Linux 跳过（140 项总计），不冒充 Windows 实测。构建通过，日志 /tmp/slipsmd-task004-round2-build.log。
- 本轮源侧执行 smoke.mjs、folder-relocation-smoke.mjs、folder-image-smoke.mjs、folder-workspace-smoke.mjs，全部通过。包含原有粘贴本地图片／模拟 PicGo 协议、late dirty 交接、owner 关闭镜像接管、根／子根、历史／位置、监听与 pin 持久化。
- Linux 最终打包（--dir）成功，三组受影响打包检查 folder-image / folder-workspace / folder-relocation 全部通过，分别见 /tmp/slipsmd-task004-images-packaged.log、workspace-packaged.log、round2-folder-packaged.log。本轮未本地重复其余既有组；最终精确 HEAD 的两平台 CI 会运行完整十组源码与十组打包后桌面检查。
- Windows 桥、Windows case 边界与真实 IME／真实图床人工项目未在本机执行；人工待办仍由 TASK-005 / Issue #9 跟踪。
- 最后 Windows-only 大小写保守保护在本轮打包验证后补齐，并重跑格式／类型／全部单元；没有再重复等价 Linux 打包流程。它仍须最终 Windows CI 及两轴完整复审。

/tmp 日志仅是本机交接线索，跨机器以提交、PR 评论和后续 CI 为证据。Xvfb :97（PID 3165008）保留供协调者复查／停止，无本任务测试或 Electron 进程遗留。真实引用回写／撤回仍未实现，版本保持 alpha.9，不发布新二进制版本。

## 最终协调者复审修正

- ef3123 两轴复审剩余 P3 临时目录规范化和 P2 ready 后失败 watcher 关闭：三组新夹具保留 allocated 路径、try 内 realpath，夹具与断言使用 canonical；失败清理原分配路径。晚期监听失败立即警告，并在同一结构队列关闭仍属于该实例的 watcher，避免关闭后续新实例。
- 新即时关闭断言先在 ef3123 构建失败，再在修正构建通过；三组源码经 symlink TMPDIR 全部成功，另对三脚本分别注入 realpath 失败，确认没有遗留分配目录。日志 /tmp/slipsmd-pr6-late-watcher-red.log 与 /tmp/slipsmd-pr6-round3-*-green.log。
- Windows CI 46170397457 已通过新不覆盖桥与 Windows case 单元检查，随后在 folder 桌面阶段清理 Chromium profile 时 EBUSY；不能据此宣称整组产品断言已通过，finally 可能掩盖原断言。已在三脚本显式记录原错误，并在确认进程退出后，对 fs.rm 的临时锁实施有上限的文件系统清理重试（不重复产品断言、不重跑 CI 来掩盖失败）。新 HEAD 仍需重新完整复审与两平台 CI。

Windows 52d2c3 CI 在 readonly handoff 断言超时后持续停在退出流程，协调者取消 run 46207215067 取回日志（Ubuntu 已通过）。原断言现已显露：等待第三窗口 contenteditable=false；另一窗口销毁会改变 Windows 前台状态，测试在该可见性断言前重新聚焦第三窗口，并保留失败时 DOM／焦点／状态诊断，断言不放宽。同时 Windows 强制退出仅 kill 父进程会留下 Chromium 子进程与锁；清理改为对本夹具 PID 执行系统 taskkill /T /F 并等父退出，新增 Windows-only 真实父子进程检查。最终仍以新 HEAD 两平台完整 CI 为准。

进一步消除测试歧义：旧 fs.mkdir(recovery) 门控不能识别原路径 stage 与新视图 stage。现按主进程 IPC 的原始新路径 candidate 精确门控，保留所有 readonly／立即保存／失败重试断言；缺失 gate 时输出移动对话框错误及目标存在情况。restore 的 CDP 调用加短时限，确保即使调试通道不响应也继续执行有界进程关闭；新增真实子进程验证该路径不会卡住。

原门控也可能在移动失败后由旧请求触发，不能证明 handoff 已开始。测试改为将旧路径 stage 在 grant 前挂起，待移动成功且明确新路径 handoff 到达后，再释放旧请求并断言其拒绝；这样不让本用例的旧路径解析句柄争用 Windows 重命名，且直接验证旧请求失败、新编辑保留。窗口聚焦仅是测试前置条件，不将其当作已确诊根因；Windows 真实结果仍待新 CI。

门控实现曾将主进程错误 envelope 当作 Promise 拒绝（64cb391），该提交的桌面用例不能作为通过证据。现按实际 `{ok:false,error}` 协议确认旧请求 ENOENT，并在新路径 gate 后显式校验旧目录消失与新文件存在。精确 IPC 双门控源码回归已通过（/tmp/slipsmd-pr6-round4-precise-gates.log）；新增资源测试使本地结果为 139 通过、3 项 Windows-only 跳过，总计 142 项。产品源码保持 52d2c3 已审内容不变，最终测试修正仍需新 HEAD 复审与两平台 CI。

76454f8 Windows CI 46208624353 通过单元后明确返回目录占用／权限错误，目标不存在，未进入新路径 gate。结合本应用递归父／子 watcher 持有 Windows 目录句柄，移动事务现先关闭相关应用监听，单次执行无替换移动，并在成功／失败的 finally 恢复当前工作区；无重试、无覆盖降级。工作区回归区分合法父监听与遗留子监听，并实际验证父笔记外部更新仍被监听。真实 Windows 结果仍须新 HEAD CI 验证。

511df58 Windows CI 46209364646 的首次“不覆盖已有目录”检查在异步监听暂停／恢复完成前读取了空错误区域；旧 visible 检查并不等待结果。现明确等待“目标已存在”文本再断言完整错误与输入保留，未放宽保护。成功移动阶段仍需新 CI 验证，不把此轮早期测试退出当作原句柄问题已解决。
