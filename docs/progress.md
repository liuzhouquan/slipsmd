# 开发进度与近期路线

这是所有 agent 的交接入口。按需阅读任务文件，再进入源码；操作规范见 [development.md](development.md)。协调者维护本文件，每个实现者维护自己的任务 progress.md；实时认领与 PR 状态同时在 GitHub 记录。

## 当前主线基线

- 产品：SlipsMD，公开 MIT，Windows 优先；Electron + TypeScript + Vue 3 + CodeMirror 6。
- 最近产品发行：[0.1.0-alpha.9](https://github.com/liuzhouquan/slipsmd/releases/tag/v0.1.0-alpha.9)。验证源码：`f5d68f97eb1c62b39726ea9eeb02adb013542bde`。
- 验证基线：70 项单元测试、七组源码与七组打包后桌面流程，两平台 [CI 46120203455](https://github.com/liuzhouquan/slipsmd/actions/runs/46120203455) 通过。
- [产品范围](product.md)、[决策](decisions.md)、[架构](architecture.md)、[验证与人工待办](validation.md) 分别保留其职责。
- 本页列出的后续事项是候选路线，不表示已认领或已实现；Done 以对应 PR 已合并且检查通过为准。

## 已交付里程碑

| 版本      | 已交付内容                                                             | 证据                                                                                  |
| --------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| alpha.1–3 | 首版编辑预览、文件工作区、多窗口、双链、关联面板、Chat、图片与主题基础 | [需求](product.md)、[实现／限制](../README.md)、[验证](validation.md)                 |
| alpha.4   | 全局文件／目录快捷方式                                                 | [阶段记录](roadmap.md#alpha4全局快捷方式)                                             |
| alpha.5   | 主区与右侧分别保存阅读位置                                             | [验证](validation.md#alpha5-阅读位置)                                                 |
| alpha.6   | 文件重命名／工作区内移动                                               | [验证](validation.md#alpha6-文件重命名移动)                                           |
| alpha.7   | 创建目录与目录内笔记                                                   | [验证](validation.md#alpha7-目录创建)                                                 |
| alpha.8   | 同文档／跨笔记／独立窗口标题锚点                                       | [验证](validation.md#alpha8-标题锚点)                                                 |
| alpha.9   | 共享增量链接索引、限并发与可重复基准                                   | [验证](validation.md#alpha9-增量工作区索引)、[原始基准](benchmarks/alpha9-index.json) |

历史记录不是逐特性 SDD，未记录的早期 spec / plan 不补造。

## 当前协作任务

以下是已核对远端 PR 的进度；完成状态以 PR 的实际合并和检查为准。审核 SHA 与完整报告保留在 PR，任务文档中的合并前 Review 快照不会覆盖它们。

| ID | 目标 | 当前状态与入口 |
| --- | --- | --- |
| TASK-001 | SDD、worktree、独立审核与主线集成流程 | Done：[PR #2](https://github.com/liuzhouquan/slipsmd/pull/2) 已合并。[spec](tasks/TASK-001/spec.md) · [plan](tasks/TASK-001/plan.md) · [交接](tasks/TASK-001/progress.md) |
| TASK-002 | 长文／大库界面测量 | Done：[PR #3](https://github.com/liuzhouquan/slipsmd/pull/3) 已合并，最终审核 HEAD 6b775ee；[CI 46146810542](https://github.com/liuzhouquan/slipsmd/actions/runs/46146810542) 两平台通过。[spec](tasks/TASK-002/spec.md) · [plan](tasks/TASK-002/plan.md) · [进度](tasks/TASK-002/progress.md) · [原始报告与局限](benchmarks/task002-ui-baseline.json) |
| TASK-003 | 移动链接修复设计与只读预览 | Done：[PR #5](https://github.com/liuzhouquan/slipsmd/pull/5) 已合并，最终审核 HEAD c0be3db；[CI 46139199281](https://github.com/liuzhouquan/slipsmd/actions/runs/46139199281) 两平台通过。[spec](tasks/TASK-003/spec.md) · [plan](tasks/TASK-003/plan.md) · [进度](tasks/TASK-003/progress.md) |
| TASK-004 | 文件夹重命名／移动 | [PR #6](https://github.com/liuzhouquan/slipsmd/pull/6)，状态以该 PR 的实际合并与检查为准；实现包含目录不覆盖、会话与多窗口同步。[spec](tasks/TASK-004/spec.md) · [plan](tasks/TASK-004/plan.md) · [进度](tasks/TASK-004/progress.md) |
| TASK-005 | Windows 真实环境人工验收 | Blocked：[Issue #9](https://github.com/liuzhouquan/slipsmd/issues/9) 保持开放。[PR #7](https://github.com/liuzhouquan/slipsmd/pull/7) 仅交付文档准备，合并不代表实测完成。[spec](tasks/TASK-005/spec.md) · [plan](tasks/TASK-005/plan.md) · [进度](tasks/TASK-005/progress.md) · [19 项清单](tasks/TASK-005/checklist.md) |

TASK-002 的界面基准是 Linux 隔离 Xvfb 合成场景，Windows 新基准尚未实跑；firstLinkQueryMs 不是独立冷建时长。TASK-003 不执行真实移动／链接回写／备份／撤回，写入流程仍需单独规格和实现。

## 后续路线与已知待办

- 先完成 TASK-004 的独立复审与最终两平台 CI，再按已审 SHA 串行合并。
- TASK-005 由具备真实 Windows 环境的维护者／测试者逐项回填，结果另走 PR；模拟 IME／PicGo、Linux 和自动化 CI 不能替代实测。
- 阅读位置在关闭关联面板变宽后偶发偏差，由 [Issue #8](https://github.com/liuzhouquan/slipsmd/issues/8) 跟踪。最新检查通过不等于根因已修复。
- 真实链接回写需要沿 TASK-003 的计划绑定、统一文件服务、冲突、备份和撤回契约继续设计，不能直接批量改用户笔记。
- tabs、多列堆叠、图谱、跨库双链、Telegram 与远程 Web 仍是次级／未来范围。各阶段意图与历史见 [roadmap.md](roadmap.md)。

新任务先由协调者指定唯一 ID、负责人和分支，通过任务 Issue／Draft PR 公布认领；接手时 fetch 并检查 PR 当前 HEAD 与未提交内容，不能沿用过去的“未认领”状态。

## 每次接手核对

1. main 的最新提交／已发布基线，任务 Issue／PR 是否已被认领或合并。
2. 对应 spec 的 AC、plan 的接口／文件范围，以及其他并行任务的依赖。
3. 当前 worktree、分支、准确 HEAD、未提交内容、已完成验证及尚未验证项。
4. 下一步、阻塞、实现者与独立审核者；不以聊天中的“已做完”替代代码／CI／PR 证据。
