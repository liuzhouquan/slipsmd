# TASK-005：Windows IME、真实 PicGo、安装向导与第三方同步环境人工验收

状态：Blocked（待真实 Windows 环境与人工操作）。负责人：agent（文档整理）／维护者（Windows 人工实测）。[人工验收 Issue #9](https://github.com/liuzhouquan/slipsmd/issues/9)；[文档 PR #7](https://github.com/liuzhouquan/slipsmd/pull/7)。

## 场景与范围

- **背景与目标**：依据 [progress.md](../../progress.md) 与 [validation.md](../../validation.md#仍需人工验证)，自动化桌面集成测试与模拟 HTTP PicGo 服务无法覆盖真实 Windows 中文输入法组合输入、真实 PicGo 图床、NSIS 安装向导及第三方同步客户端的文件锁定与冲突行为。本任务建立可审计、可逐项记录的人工验收规格与测试单，并在真实环境中完成执行与结论回填。
- **范围**：
  1. **Windows 中文输入法（IME）**：微软拼音与常用第三方输入法在实时预览与源码模式下的组合输入（composition）、候选框定位、跨行编辑、撤销／重做与链接补全交互。
  2. **真实 PicGo 与图床上传**：连接本机真实 PicGo 服务（默认 `http://127.0.0.1:36677/upload`），覆盖上传成功、代理／断网失败、`pending-images` 临时图片保留与重试／切回本地保存。
  3. **Windows 安装向导与系统集成**：验证 NSIS 安装包（自定义目录向导）与便携版 zip 的安装、启动、`.md` 文件关联、`io.slipsmd.desktop` 应用标识、旧版数据迁移与卸载行为。
  4. **第三方同步、缩放与多窗口资源**：在 OneDrive / Syncthing / Git checkout / 杀毒软件实时扫描下验证外部更新、编辑冲突保护与安全移动失败回退，并记录高 DPI 缩放、多显示器与 1/3/5 窗口资源占用。
- **非目标**：
  - 本任务本身不修改产品源码（`src/`）；验收中发现的缺陷单列修复任务或后续提交，不将推测修改写成已验证。
  - 严禁使用 Linux 模拟环境、Playwright 自动键入或本地模拟 PicGo 服务替代人工实测结果。
  - macOS 验收不纳入本轮 Windows 优先验收阻塞项，可在清单中单独保留 `未验证` 标注。

## 文档交付与任务完成分别验收

PR #7 本轮只合并文档准备，不以真实环境验收完成为前提。文档交付条件是：D-1 清单、源码／配置与相对链接一致；D-2 所有未执行项明确为未验证，Issue #9 保留阻塞、负责人及下一步；D-3 精确 HEAD 的独立审核与 Windows / Ubuntu 必需 CI 通过。合并文档后 TASK-005 仍 Blocked；不得用 PR 关闭 Issue #9。

下列 AC-1..AC-4 是后续真实人工验收的完成门槛，仍全部待执行。测试者回填后另开结果 PR，经审核和 CI 通过才能标为 Done。

## 人工验收条件

| ID | 可观察的结果 | 失败／边界条件 |
| --- | --- | --- |
| AC-1 | 在真实 Windows 桌面运行当前目标版本或构建产物，完成 [checklist.md](checklist.md) 中的微软拼音／中文输入法全项检查并记录结果 | 候选词未上屏即触发文档修改／光标跳动、标记附近乱序、撤销破坏拼音串或与 `[` 补全冲突时记为失败并附复现步骤 |
| AC-2 | 连接真实 PicGo 与实际图床完成成功上传、关闭 PicGo／断网失败与切回本地保存检查 | 未启动真实 PicGo 时粘贴是否给出明确错误、失败临时文件是否保留在 `pending-images` 须如实记录 |
| AC-3 | 完成 Windows NSIS 安装向导、文件关联打开与便携 zip 运行检查 | 安装目录权限异常、`.md` 双击打开未传入目标文件或旧版目录迁移异常时记录失败详情 |
| AC-4 | 完成第三方同步（OneDrive / Syncthing / Git）与多显示器／多窗口资源检查，所有记录附真实系统版本、安装包版本／SHA、操作日期与观察结果，无空白假通过 | 未执行或缺少环境的条目必须保持 `未验证`，不得标注为通过 |

## 待决策与依赖

- **阻塞条件**：当前开发代理运行在 Linux/WSL 环境，无法直接人工操作 Windows IME 候选框、真实 PicGo 图床账号与 OneDrive／NSIS 安装向导交互；须由具备真实 Windows 10/11 环境的测试者或维护者按 [checklist.md](checklist.md) 逐项执行并提交实测记录。
- 执行前确认待测版本（例如 GitHub Release `v0.1.0-alpha.9` 或对应 CI 产出的 Windows `slipsmd-*-x64.exe` / `.zip`），并在独立临时测试目录中操作，避免影响个人正式笔记。
