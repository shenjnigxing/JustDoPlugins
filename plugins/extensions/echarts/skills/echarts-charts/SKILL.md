---
name: echarts-charts
description: Render an interactive offline ECharts chart in the conversation from categories and numeric series, with chart-type switching, dark theme and PNG/SVG export. Use for trends, comparisons, distributions and KPI breakdowns even when the user does not name ECharts. 趋势图、对比图、分布图、指标拆解等数据可视化。
---

# Interactive charts

For a chart request, prefer the ECharts MCP tool so the user receives a real
interactive chart in the message instead of a table, an ASCII sketch or an HTML
file. This is separate from HTML widgets and diagram editors.

1. Call `create_chart` with:
   - `categories`: ordered labels, one per data point, in the user's language.
   - `series`: one or more entries, each with a `name` and a `data` array of
     finite numbers that has exactly one value per category.
   - optional `title`, `chartType` (`bar`, `line`, `area`, `pie`,
     `scatter`), `unit`, `stacked`, `horizontal`, `smooth` and `note`.
2. Limits: at most 120 categories, 8 series and 600 values in total. Every
   series must cover every category. Missing values are not allowed; drop the
   category or fill a real value instead of guessing.
3. Pick the chart type from the question: comparisons across categories →
   `bar`; change over time → `line` or `area`; parts of a whole → `pie`;
   relationship between two measures → `scatter`. A pie chart renders exactly
   one series; use a bar chart when several series must be compared.
4. The successful result embeds the chart view. Do not substitute a Markdown
   table, a code block, an image or a claim that a chart opened. The user can
   switch the chart type, switch the theme, read the data table and export PNG
   or SVG inside that view.
5. When the user changes the chart in the view, the chart service reports the
   applied update through the tool result. Do not repeat the chart with a new
   identifier unless the data itself changed.
6. If the tool is unavailable or fails, say so accurately and offer a plain
   table instead of claiming an interactive chart.
