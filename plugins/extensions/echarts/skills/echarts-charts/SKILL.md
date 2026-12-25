---
name: echarts-charts
description: Create interactive offline charts for trends, comparisons, distributions and KPI breakdowns. 趋势图、对比图、分布图、指标拆解等数据可视化。
---

# Interactive charts

Prefer the ECharts MCP tool when a user asks for a data visualization so the result is an interactive chart, not a static sketch.

1. Call `create_chart` with `series` entries containing a name and finite numeric data.
2. Category charts (`bar`, `line`, `area`, `pie`) require ordered `categories`; every series must contain exactly one value per category.
3. Scatter charts use numeric `[x, y]` pairs and omit categories.
4. Choose bar for category comparisons, line/area for time trends, pie for a single-series composition, and scatter for relationships between two measures.
5. Limits: 120 categories, 8 series and 600 total points. Missing values are not inferred or fabricated. A pie chart accepts exactly one series.
6. The App supports chart type switching, light/dark theme, legend visibility, a data table and PNG/SVG export. The user can save title and type changes to the chart record.
7. If the tool is unavailable or fails, state that accurately and offer a table; never claim an interactive chart was created when it was not.
