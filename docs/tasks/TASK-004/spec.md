# TASK-004：文件夹重命名／移动设计与实现

状态：Review。负责人：PR #6 原实现者；集成修正由 coordinator 分配的唯一写入 agent 负责。[PR #6](https://github.com/liuzhouquan/slipsmd/pull/6) 记录实际 HEAD、独立审核与 CI。

## 场景与范围

- **用户场景与问题**：用户在工作区中创建和整理目录后，需要将已有文件夹重命名或移动到工作区内的其他已有文件夹下。当前首版仅支持单文件重命名／移动，文件夹只能通过外部文件管理器操作，容易导致已打开笔记、右侧历史、阅读位置、窗口授权路径和快捷方式失去同步。
- **范围**：
  - 在 `src/main/relocation.ts` 新增 `folderMoveTarget(source, root, destination)`，校验源目录位于当前工作区内（且非工作区根目录本身），目标使用相对工作区路径，拒绝隐藏／忽略目录、无效名称、父目录缺失、向自身或子目录内移动、以及 Windows 仅改大小写。
  - 在统一文件服务 `DocumentStore`（`src/main/documents.ts`）新增 `relocateFolder(sourceDir, targetDir)`：登记结构屏障并等待已进入的文件操作完成，阻止后来的 open/create/stage/save/append 等操作穿透，再捕获稳定会话集合；普通文件操作保留逐文件队列与有序多锁。实施不覆盖保护（目标存在任何文件／目录／符号链接或存在活动会话／恢复草稿时拒绝）、源目录下存在未保存修改（`dirty`）、未恢复草稿或外部版本冲突时拒绝；安全重命名后同步更新所有受影响会话路径并保留各会话的 `owner`、`revision`、`eol` 与 `bom`；关闭窗口不复活会话。Windows 目标会话／lease／草稿采用保守大小写拒绝保护；来源仅大小写不同的活动路径拒绝并提示重新打开，不合并或迁移不确定身份（即使确为 case-sensitive A/a 也只保守拒绝）。
  - 在 `src/main/index.ts`、`src/preload/index.ts`、`src/shared/types.ts` 新增 `moveFolder` IPC 与 `folderRelocated` 广播事件：同步更新所有窗口的 allowed/initial；以被移动目录或子目录为工作区的窗口迁移 root、重建 watcher、释放旧索引并基于新根查询。同步固定快捷方式与最近工作区路径并持久化；已关闭笔记的历史和阅读位置也按目录边界映射。
  - 在 `src/renderer/src/components/FileTree.vue` 与 `src/renderer/src/App.vue` 增加文件夹重命名／移动入口与统一移动对话框支持：提交前保存已修改正文，成功后更新主／右侧视图、标题、右侧历史、主／右侧阅读位置缓存、`creationFolder`、展开定位移动后的文件夹并刷新工作区；提示用户检查笔记内旧链接与相对图片路径。
  - 新增单元测试（`test/relocation.test.ts`）与真实 Electron 桌面集成测试（`scripts/folder-relocation-smoke.mjs`，纳入 `scripts/desktop.mjs`）。
- **非目标**：
  - 不重写笔记正文中的 Markdown 链接或相对图片路径；TASK-003 只交付只读预览，实际引用回写仍须另立任务。
  - 不实现文件夹删除、跨磁盘／跨工作区移动或移动工作区根目录本身。
  - 不修改 `Chat.md` 收集箱位置语义；工作区根目录的 `Chat.md` 保持原位。
- **数据、窗口与平台影响**：
  - 不改写任何 Markdown 文件字节；已打开且未修改的文档保留原 `BOM` / `CRLF` 与 `revision`。
  - 跨窗口同步：任一窗口移动文件夹后，其他窗口中已打开的该目录下笔记、只读镜像、历史与允许路径同步更新，若另一窗口内有未保存编辑或冲突则拒绝移动。
  - 平台：Windows 使用固定可信 PowerShell 程序调用 .NET Framework Directory.Move（最终为 Win32 MoveFile），由无替换系统调用拒绝已有目标，不再假设 Node/libuv rename 的语义；Linux 使用本项目构建并打包的 C 工具调用 renameat2(RENAME_NOREPLACE)，原子拒绝包括竞态新建空目录在内的已有目标。工具缺失、内核／文件系统不支持时失败关闭，两平台均绝不回退 Node fs.rename。Windows 桥有进程时限；结束异常时只核对源／目标身份来辨认已完成的移动，不进行第二次移动或覆盖。macOS 的目录移动暂不支持。Windows 构建不调用 C 编译器；系统 PowerShell 5.1 运行固定 EncodedCommand，路径只走 stdin UTF-8 JSON，不插值用户命令、不改变执行策略，运行时组件缺失／策略拒绝失败关闭；Linux dev/test/build 明确需要 cc，安装包运行无需 cc。
  - 创建、移动、工作区切换与建窗的完整结构 IPC 操作共用顺序队列，覆盖授权、磁盘移动和所有窗口／设置更新，不能在等待监听重建时交叉修改路径。
  - 其他窗口在磁盘移动期间刚输入的本地 dirty 文本必须带入新路径视图，并通过统一服务立即暂存；新视图暂存完成前禁止继续输入，Ctrl+S 等待同一暂存承诺，成功后继续自动保存。旧路径暂存失败或新路径草稿失败不能用 clean 快照覆盖本地文本；新草稿失败显示错误并允许明确保存重试，只读镜像不能获得写入权。owner 在移动期间关闭仍向存活镜像发送新路径通知，但不复活已关闭会话。
  - 图片在 FileReader／占位符开始前取得主进程的文档 owner lease，覆盖上传及 URL 替换／stage 完成；源／目标范围有 lease 时拒绝文件和目录移动。上传进行中不能提前释放，owner 关闭时未发 IO 的 lease 清理、已发 IO 的保留至完成。PicGo 原图在 URL 已 stage 确认前保留；失败或 owner 消失不删除原图。
  - 工作区监听等待 ready/error/窗口关闭；目录移动后的早期失败返回“已移动”的 warning，ready 后失败发送同样准确的 warning 事件；失败 watcher 关闭，普通切根失败恢复原工作区。桌面检查临时初始化受 try/finally 保护，进程退出未确认时保留目录。
  - 不承诺与外部同步进程组成事务，也不承诺撤销外部进程在移动前后的修改。原子目标不覆盖不能由 lstat 二次检查替代。

## 验收条件

| ID | 可观察的结果 | 失败／边界条件 |
| --- | --- | --- |
| AC-1 | 在工作区内重命名文件夹或将文件夹移动到另一个已有文件夹下，磁盘目录与其中所有子目录和 Markdown 文件完整迁移，文件树刷新并展开定位到新目录 | 目标已存在文件／文件夹／符号链接、父目录不存在、移动到自身或子目录、工作区外或隐藏／忽略目录、Windows 仅改大小写均被拒绝且源目录保持不变 |
| AC-2 | 移动经由统一 `DocumentStore` 执行：目录下有未保存修改、外部磁盘修改冲突、源／目标路径存在恢复草稿或目标下存在活动会话时拒绝移动 | 跨文件系统或无权限时返回明确中文错误提示，不破坏源目录与现有草稿 |
| AC-3 | 移动后，所有窗口中受影响的已打开主／右侧文档路径、标题、只读／编辑所有权、全部右侧导航历史／阅读位置缓存、窗口授权、目录／子目录工作区 root/watcher、固定入口与链接索引均同步更新 | 包括已释放笔记的历史；不自动改写正文引用；监听／设置保存失败准确报告“目录已移动”的警告 |
| AC-4 | 单元测试覆盖文件夹路径校验、不覆盖保护、脏会话／草稿／外部冲突拒绝、多会话更新与跨窗口同步；真实 Electron 桌面回归覆盖界面操作、错误保留输入、跨窗口同步与重启后快捷方式保留 | `npm run format:check`、`npm run typecheck`、`npm test`、`npm run build` 与 `npm run test:desktop` 全部通过 |

## 待决策与依赖

- moveFolder 返回 `{ path, warning }`；folderRelocated 携带 `{ previous, path }`，活动笔记分别使用 relocated `{ previous, document }` 事件。后续实际引用回写需另立规格。
- 协调者已授权为不覆盖保证增加小型 Linux 原生工具、Windows 固定 API 桥、构建／打包配置与 README 平台说明。package.json 只增加 native 构建钩子，保留 TASK-002 的 benchmark:ui；不修改其基准脚本／报告或总进度文件。

Windows 主进程目录移动在结构队列内先暂停本应用与源／目标交叠的父／子工作区监听句柄，只执行一次无替换移动；finally 按当前根恢复仍存活窗口的监听。失败时原根恢复、原始移动错误保留；成功后恢复失败返回准确警告。父工作区监听属于合法活动监听，不应被测试误判为子工作区泄漏。
