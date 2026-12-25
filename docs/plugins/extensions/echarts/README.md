# ECharts 扩展

ECharts 是基于 [Apache ECharts](https://echarts.apache.org/) 的交互式图表扩展。图表由 MCP 工具创建，MCP App 在当前视图中呈现；浏览器资源在构建时打入交付包，运行时不访问 CDN 或公共服务。上游源码与发行信息见 [apache/echarts](https://github.com/apache/echarts)。

## 安装与启动

在匹配版本的 OpenClaw 中导入 `dist/plugins/extensions/echarts/` 完整目录或 `dist/archives/extensions/` 下的归档，然后启用扩展 `echarts`。扩展声明的 stdio MCP 服务为 `echarts`。宿主提供持久目录 `PLUGIN_DATA`；独立运行时必须显式设置绝对路径 `MCP_APP_DATA_DIR`，不会猜测用户目录。

## 使用

调用 `create_chart` 并传入标题、类型、分类和数值系列。支持：

- 柱状图、折线图、面积图、饼图和散点图。
- 分类图使用 `categories` 与等长数值数组；散点图使用 `[x, y]` 数值点对。
- 图表类型切换、明暗主题、图例显示、数据表、PNG 与 SVG 导出。导出通过 MCP Apps 的标准 `downloadFile` 能力交给宿主处理，不在沙箱中直接触发浏览器下载；宿主未提供该能力时会明确提示失败。
- 修改标题或图表类型后，通过“保存修改”写回插件数据目录；`read_chart` 可读取保存的规格。

示例输入：

```json
{
  "title": "月度收入",
  "chartType": "bar",
  "categories": ["一月", "二月", "三月"],
  "series": [{ "name": "线上", "data": [120, 150, 180] }]
}
```

## 数据契约与限制

| 项目 | 限制 |
| --- | --- |
| 图表记录 | 最多 64 张，超过上限时淘汰最早记录 |
| 系列 | 1–8 个 |
| 分类 | 1–120 个；散点图不使用分类 |
| 数值点 | 每张图最多 600 个 |
| 标题 | 最多 160 字符 |
| 系列名和分类标签 | 最多 80 字符 |
| 备注 | 最多 2,000 字符 |
| 饼图 | 仅允许一个系列，数值必须非负 |
| 水平柱状图 | 仅柱状图 |
| 堆叠 | 柱状图、折线图、面积图 |
| 平滑 | 折线图、面积图 |

可选字段包括 `unit`、`note`、`horizontal`、`stacked` 和 `smooth`；它们只改变受控展示配置。输入采用声明式 JSON，不接受 JavaScript、HTML、任意 ECharts option 或外部资源 URL。无效输入明确拒绝，不自动截断或修复数据。

## 架构与数据

- `extension.ts` 只负责 OpenClaw 扩展注册。
- `server.ts` 负责 MCP 工具、资源、参数校验和 SQLite 记录。
- `app.ts` 负责图表交互、主题、导出与共享标题栏协商。
- `chart-spec.ts` 是前后端共用的纯数据契约与 option 构造模块。
- `shared/assets.ts` 提供带完整性校验的离线 App 资源服务；`shared/data-directory.ts` 提供受管数据目录；插件内 `chart-store.ts` 使用 Node SQLite 实现独立命名空间的记录持久化。

图表规格保存在 `echarts-v2.sqlite`（独立命名空间 `echarts-v2`），不会读取旧版插件的 `charts.sqlite` 记录。最多保留 64 张图表；达到上限时淘汰最早记录。对话历史由宿主管理，插件不复制聊天记录或模型执行状态。

## 自动化测试覆盖

- `tests/echarts.test.mjs`：图表数据契约、类型转换、非法字段、数值边界及 SQLite 存储行为。
- `tests/echarts-mcp.test.mjs`：真实 stdio MCP 服务的工具发现、创建、更新、读取、错误输入、进程重启持久化和数据目录隔离；依赖先执行 `npm run build`。
- `npm run test:apps`：自动发现 ECharts App，使用 Chrome 验证真实初始化、图表渲染、类型切换、主题、图例、数据表、重命名、保存、另存、PNG/SVG 导出、共享标题栏、窄视口和旧宿主回退。
- `tests/ui-smoke.mjs` 的独立端到端工作流仍覆盖 Univer / Perspective；ECharts 的核心界面交互由 `tests/app-contract.test.mjs` 中的真实 Chrome AppBridge 场景覆盖，MCP 服务持久化由 `tests/echarts-mcp.test.mjs` 覆盖。两者均须实际运行后才能判定通过。

## 运行资源与许可

ECharts 以锁定版本 `6.1.0` 安装并由构建器打包，Apache-2.0。构建产物中的第三方许可清单由仓库构建脚本生成。禁止运行期 CDN、动态依赖安装和外部图表服务。

## 验证状态

本次代码提交包含图表规格单元测试。构建、真实浏览器 App 契约测试、独立打包及匹配版本 OpenClaw 宿主验收，必须在具备 Node 24.16+、锁定依赖、Chrome 和宿主环境的工作区实际执行后，才能记录为通过。仓库代码提交本身不代表这些检查已经通过。
