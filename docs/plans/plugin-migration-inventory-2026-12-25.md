# JustDoPlugins 插件迁移盘点（2026-12-25）

## 核查范围与基线

本次核查的唯一架构基准为 `liangxhao/JustDoPlugins` 的 `dev` 分支；目标开发分支为 `shenjnigxing/JustDoPlugins` 的 `dev`。旧插件来源以目标仓库 `main` 分支为准，不能只比较目标 `dev`，否则会遗漏旧插件。

已检查三个分支的完整 Git tree（均未截断）：

| 仓库 / 分支 | Extensions 插件 | 插件源码文件数 |
| --- | --- | ---: |
| `shenjnigxing/JustDoPlugins:main`（旧实现来源） | Blender、ECharts、Excalidraw、Perspective、Studio3D、Univer | 1,520 |
| `shenjnigxing/JustDoPlugins:dev`（目标分支） | Perspective、Sculta、Univer | 71 |
| `liangxhao/JustDoPlugins:dev`（架构基准） | Perspective、Sculta、Univer | 71 |

目标 `dev` 与上游 `dev` 的完整 Git tree 路径和 blob SHA 均一致（新增、缺失、内容不同均为 0）。这说明目标 `dev` 当前已处于上游代码基线，不代表旧 `main` 中的其他插件已经迁移。

旧 `main` 的 `plugins/` 下只发现 `extensions/` 类型；未发现独立的 skills、mcp-servers 或 hooks 插件目录。

## 逐插件清单与处置

| 插件 | 旧 main | 上游 dev | 目标 dev 当前状态 | 处置与验收要求 |
| --- | --- | --- | --- | --- |
| Perspective | 存在，23 个文件 | 存在，25 个文件 | 与上游一致 | 直接采用上游版本；不迁移旧实现，不重复开发。核对文档和现有测试即可。 |
| Univer | 存在，22 个文件 | 存在，23 个文件 | 与上游一致 | 直接采用上游版本；不迁移旧实现，不重复开发。核对文档和现有测试即可。 |
| Sculta | 旧 main 不存在 | 存在，22 个文件 | 与上游一致 | 保留上游现有实现，不重复开发。 |
| ECharts | 存在，9 个文件 | 不存在 | 不存在 | 基于上游当前扩展、MCP App、共享服务、构建及打包规范重新实现；旧代码只用于确认需求，不迁移代码结构。 |
| Excalidraw | 存在，10 个文件 | 不存在 | 不存在 | 基于上游当前扩展、MCP App、共享服务、构建及打包规范重新实现；旧代码只用于确认需求，不迁移代码结构。 |
| Studio3D（独立 3D 候选） | 存在，1,437 个文件 | 不存在 | 不存在 | 旧实现包含 1,424 个 vendor 文件（约 17.45 MB），来自 Everything 3D Studio，许可证为 AGPL-3.0-only。需要重新设计为遵循上游扩展架构的独立 3D 插件；不得直接搬运旧 vendor 目录，不依赖单独安装的大型桌面软件。与 Sculta 的脚本/CAD 建模能力明确区分，避免重复实现。 |
| Blender | 存在，19 个文件 | 不存在 | 不存在 | 旧实现通过本机回环桥驱动用户已安装并运行的 Blender，不能独立工作，不符合本次独立插件约束；列入旧插件盘点，但不迁移该实现。Studio3D 的重写不得依赖 Blender。 |

## 旧插件规模记录

| 旧插件 | 文件数 | 源文件总大小 |
| --- | ---: | ---: |
| Blender | 19 | 102,009 bytes |
| ECharts | 9 | 45,361 bytes |
| Excalidraw | 10 | 70,056 bytes |
| Perspective | 23 | 154,532 bytes |
| Studio3D | 1,437 | 17,450,338 bytes |
| Univer | 22 | 119,257 bytes |

## 上游架构约束

实施前及每个插件实现期间，遵循上游 `AGENTS.md`、`docs/development/architecture.md`、`docs/development/mcp-app-development.md`、`docs/development/mcp-app-checklist.md`、`docs/development/testing.md`、`docs/development/delivery.md`：

- 插件源码放在 `plugins/<type>/<name>/`；共享实现只放入确实跨插件复用的 `shared/`。
- 扩展入口、`openclaw.plugin.json`、MCP 服务和 MCP App 按职责分离；浏览器端不得导入 Node 或服务端模块。
- 依赖在根 workspace 管理并锁定；运行资源随插件包交付，不依赖运行时联网或安装依赖。
- 不修改上游公共框架、构建机制、测试框架或打包机制来迁就新插件。
- 各插件详细文档维护在 `docs/plugins/extensions/<name>/README.md`；源码目录 README 只保留简介和文档入口。
- 不将仅有清单声明、占位界面或未验证的功能描述为已完成。

## 分阶段状态

| 阶段 | 状态 | 说明 |
| --- | --- | --- |
| 三分支完整 tree 盘点 | 已完成 | 已比较旧 main、目标 dev、上游 dev。 |
| 插件清单与差异分类 | 已完成 | 见上表，旧插件无遗漏。 |
| Perspective / Univer 上游版本确认 | 已完成（代码基线） | 目标 dev 与上游 dev 完全一致；不重复复制或重写。 |
| Sculta 保留确认 | 已完成（代码基线） | 目标 dev 保留上游版本。 |
| ECharts 重写 | 实现初稿已提交，未验收 | 已建立新架构入口、MCP 服务、图表契约、交互 App、Skill、文档与 ECharts 锁定依赖；构建、浏览器测试、打包和宿主验收尚未执行。 |
| Excalidraw 重写 | 未开始 | 完成后独立构建、功能、测试、打包验收。 |
| Studio3D 独立 3D 重写 | 未开始 | 先明确与 Sculta 的能力边界，再实现和验收。 |
| Blender 旧实现处置 | 已确认不迁移 | 不将本机 Blender 依赖带入新插件。 |
| 全量回归与最终交付 | 未开始 | 以实际执行的命令和结果记录，不推定通过。 |

## 验收记录规则

每个新插件分别记录类型检查、构建、单元/契约测试、真实浏览器功能检查、离线运行资源检查、独立导入目录与归档包内容检查。任何未执行或失败的项目均保持未完成状态。宿主内导入、启停和权限验收如未在匹配版本 OpenClaw 环境执行，必须单独标记为未验收。

本盘点只记录已核查的仓库事实与迁移范围，不代表 ECharts、Excalidraw 或 Studio3D 已经实现。
