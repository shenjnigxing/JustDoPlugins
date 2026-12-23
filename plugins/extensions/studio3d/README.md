# 3D Studio 扩展

在 OpenClaw 中使用完整的 3D 工作室：建模、修改器、材质节点、动画、渲染与合成都在插件内部运行，不需要登录第三方平台、不需要安装额外软件，也不需要连接外网。

- 扩展 ID：`studio3d-app`
- MCP 服务：`studio3d`

完整使用说明、MCP 工具、离线运行方式、已知限制和许可信息见 [3D Studio 详细文档](../../../docs/plugins/extensions/studio3d/README.md)。
开发与交付流程见[开发指南](../../../docs/development/README.md)。

工作室源码取自上游 Everything 3D Studio（AGPL-3.0-only），保留在 `vendor/everything-3d/`，上游许可与第三方声明随交付包分发。

请使用仓库根目录的 `npm run pack:apps` 生成交付包；打包时会自动将详细文档复制为包内 README。
