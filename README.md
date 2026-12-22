# JustDo Plugins

JustDo / OpenClaw 的扩展集合。仓库当前维护四类可组合的工作区能力：**Univer 表格、Perspective 数据分析、ECharts 数据可视化、Excalidraw 白板与草图**。

本 README 面向使用者，介绍各扩展对应的上游项目、适用场景、主要能力和在 JustDo 中的使用方式。具体可用功能以当前扩展版本及宿主实际加载结果为准；上游官网介绍的是项目能力，不代表本仓库已经集成其全部功能。

## 扩展一览

| 扩展 | 主要用途 | 官方网站 / 文档 |
|---|---|---|
| **Univer** | 在线电子表格、公式计算、格式编辑与协作式文档工作流 | [Univer 官网](https://univer.ai/) · [官方文档](https://docs.univer.ai/) |
| **Perspective** | 面向数据集的交互式分析、透视表、筛选、分组与聚合 | [Perspective 官网](https://perspective.finos.org/) · [用户指南](https://docs.rs/perspective/latest/perspective/) · [GitHub](https://github.com/finos/perspective) |
| **Apache ECharts** | 通过配置生成丰富的交互式图表和数据大屏 | [ECharts 官网](https://echarts.apache.org/) · [示例库](https://echarts.apache.org/examples/en/index.html) · [配置项手册](https://echarts.apache.org/en/option.html) |
| **Excalidraw** | 手绘风格白板、流程图、架构草图和协作式视觉表达 | [Excalidraw 在线应用](https://excalidraw.com/) · [官方文档](https://docs.excalidraw.com/) · [GitHub](https://github.com/excalidraw/excalidraw) |

## 选择合适的扩展

- 需要**录入、整理和计算结构化数据**：使用 Univer。
- 需要**对较大的数据集进行探索、切片、分组和聚合**：使用 Perspective。
- 需要**把数据转成趋势图、对比图、分布图或仪表盘**：使用 ECharts。
- 需要**梳理思路、画流程、讨论系统架构或快速画草图**：使用 Excalidraw。

这些扩展解决的问题不同，可以组合使用：先用 Univer 整理数据，再用 Perspective 探索数据结构，随后用 ECharts 展示关键指标；需要解释业务流程或系统关系时，再用 Excalidraw 绘制配套示意图。

---

## 1. Univer — 电子表格与文档编辑

**适用场景**

- 创建和编辑电子表格，维护清单、台账、预算和项目数据。
- 使用单元格格式、公式和常见表格编辑能力整理数据。
- 将结构化数据作为后续分析、图表展示或 Agent 工作流的输入。

**如何使用**

1. 在 JustDo 中启用 Univer 扩展，并打开其提供的表格工作区。
2. 新建表格，或在当前扩展支持的情况下导入/载入已有数据。
3. 在单元格中录入数据，按需要设置格式、公式和表格结构。
4. 完成整理后，将表格作为后续数据分析或可视化步骤的输入；是否支持直接传递数据取决于宿主集成能力。

**官方资源**

- [Univer 官网](https://univer.ai/)
- [Univer 文档](https://docs.univer.ai/)
- [Univer GitHub](https://github.com/dream-num/univer)

## 2. Perspective — 交互式数据分析

**适用场景**

- 对 CSV、JSON 或其他表格型数据进行探索。
- 通过透视视图观察不同维度的数据分布和指标变化。
- 对数据进行筛选、排序、分组和聚合，快速定位异常或趋势。
- 面向分析场景构建可交互的数据视图，而不只是静态图表。

**如何使用**

1. 在 JustDo 中启用 Perspective 扩展，打开数据分析视图。
2. 按扩展当前支持的入口载入数据集。
3. 选择需要分析的字段，配置行列维度、筛选条件和聚合方式。
4. 在交互视图中调整维度和过滤条件，逐步缩小分析范围。
5. 将分析结论用于报告或交给 ECharts 等扩展进行进一步展示（跨扩展自动传递能力以实际集成为准）。

**官方资源**

- [Perspective 官网](https://perspective.finos.org/)
- [Perspective GitHub](https://github.com/finos/perspective)
- [Perspective API / Viewer 参考](https://docs.rs/perspective/latest/perspective/)

## 3. Apache ECharts — 专业数据图表

**适用场景**

- 绘制折线图、柱状图、饼图、散点图、热力图、地图、关系图等。
- 对比多个指标、观察时间序列趋势、展示分类占比和数据分布。
- 构建支持提示框、图例、缩放、数据筛选等交互能力的图表。
- 将数据分析结果转化为可读性更强的图形表达。

**如何使用**

1. 在 JustDo 中启用 ECharts 扩展，打开图表创建或编辑入口。
2. 准备图表数据，并确认字段与数据类型正确。
3. 选择合适的图表类型，配置数据系列、坐标轴、图例、提示框和布局。
4. 使用预览检查数据映射、标签、单位、空值和交互行为。
5. 保存或在当前工作区中使用图表。具体保存、导出和复用能力以扩展实际提供的入口为准。

**配置学习路径**

- 初学者：先看[官方示例库](https://echarts.apache.org/examples/en/index.html)，按目标图形选择示例。
- 需要精确控制图表：查阅[配置项手册](https://echarts.apache.org/en/option.html)，重点了解 `series`、`dataset`、`xAxis`、`yAxis`、`legend`、`tooltip`、`dataZoom`。
- 需要自定义交互：参考[官方教程](https://echarts.apache.org/handbook/en/get-started/)和对应组件文档。

**官方资源**

- [Apache ECharts 官网](https://echarts.apache.org/)
- [官方示例](https://echarts.apache.org/examples/en/index.html)
- [配置项手册](https://echarts.apache.org/en/option.html)
- [GitHub](https://github.com/apache/echarts)

## 4. Excalidraw — 白板、流程图与草图

**适用场景**

- 绘制业务流程、用户旅程、系统架构和模块关系。
- 在需求讨论中快速表达想法，标注问题和方案。
- 使用手绘风格的矩形、箭头、连线、文本和自由绘制工具制作草图。
- 将复杂说明转化为团队容易理解的视觉材料。

**如何使用**

1. 在 JustDo 中启用 Excalidraw 扩展，打开白板画布。
2. 使用形状、箭头、连线、文本和自由绘制工具组织内容。
3. 通过拖动、缩放和对齐调整布局，使用颜色或分组区分模块。
4. 完成后按扩展当前提供的保存或导出入口处理画布；导出格式及自动保存行为以实际集成为准。

**官方资源**

- [Excalidraw 在线应用](https://excalidraw.com/)
- [Excalidraw 官方文档](https://docs.excalidraw.com/)
- [Excalidraw GitHub](https://github.com/excalidraw/excalidraw)

---

## 在 JustDo 中启用和使用扩展

1. **获取扩展**：从 JustDo 支持的扩展安装/管理入口安装本仓库中对应的扩展包，或按项目部署说明将扩展部署到宿主。
2. **启用扩展**：在宿主的扩展管理界面确认扩展已启用，并完成其要求的权限或配置。
3. **打开工作区**：从 JustDo 对应的插件入口进入 Univer、Perspective、ECharts 或 Excalidraw。
4. **按任务操作**：按照上方各扩展的步骤创建表格、分析数据、制作图表或绘制白板。
5. **验证结果**：首次使用时先用小规模样例验证编辑、渲染、保存和重新打开等关键流程，再投入正式工作。

> **关于功能范围：** Univer、Perspective、ECharts 和 Excalidraw 都是独立上游项目。本仓库的扩展是对上游能力的宿主适配，具体功能、数据导入导出方式、持久化和权限行为取决于扩展当前实现及 JustDo 宿主版本。请不要将上游官网展示的全部功能理解为本扩展已经逐项支持。

## 开发与源码

- 本仓库：<https://github.com/shenjnigxing/JustDoPlugins>
- 扩展源码、构建脚本、版本和开发说明以仓库当前分支中的实际文件为准。
- 提交问题时，请附上扩展名称、JustDo / 宿主版本、复现步骤和控制台错误信息。
