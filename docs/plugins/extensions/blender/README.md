# Blender 扩展

驱动用户本机已打开的 Blender 会话：读取场景、对象、材质与节点树，用白名单操作修改场景，取视口预览，并保存或导出文件。扩展附带一个 Blender 扩展包，安装后由 MCP 服务通过回环套接字与 Blender 通信。

| 项目         | 值                                            |
| ------------ | --------------------------------------------- |
| 扩展 ID      | `blender-app`                                  |
| MCP 服务     | `blender`                                      |
| 版本         | 0.1.0                                          |
| 源码目录     | `plugins/extensions/blender/`                  |
| 交付目录     | `dist/plugins/extensions/blender/`            |
| 归档         | `dist/archives/extensions/`                   |

本扩展需要本机安装 Blender，并启用随扩展交付的 Blender 扩展包。它不替代 Blender 桌面端：建模、雕刻、材质编辑和最终渲染仍在 Blender 中完成，扩展提供的是检查、受控修改与预览。

## 安装

1. 解压或安装本扩展后，在交付目录中找到 `dist/blender_bridge.zip`。
2. 在 Blender 中打开「编辑 > 偏好设置 > 附加组件」，选择从磁盘安装该 zip，或直接把 zip 拖入 Blender 窗口。
3. 安装后在 3D 视图侧栏的「OpenClaw」标签中启动桥接。桥接默认监听 `127.0.0.1:9765`，端口可在扩展偏好设置中修改。
4. 启用本扩展。宿主连接后，工具会读取桥接发布的端口与令牌。

桥接只监听回环地址，并要求每个请求携带该次会话的令牌。其他本机进程无法在不知道令牌的情况下驱动 Blender。

## MCP 工具

| 工具                     | 作用                                                          | 写入 |
| ------------------------ | ------------------------------------------------------------- | ---- |
| `blender_status`         | 桥接是否可达、Blender 版本、当前文件与是否有未保存修改         | 否   |
| `describe_scene`         | 渲染引擎、帧范围、集合、对象数量与对象列表                    | 否   |
| `list_objects`           | 按名称排序的对象列表，可分页                                    | 否   |
| `describe_object`       | 单个对象的变换、修改器、材质槽、自定义属性与网格数据           | 否   |
| `list_materials`         | 材质列表、用户数、节点数与基础色                              | 否   |
| `describe_node_tree`     | 按名称读取节点树：节点类型、插槽与连线                         | 否   |
| `capture_viewport`       | 取 3D 视口或相机画面，作为 PNG 预览                            | 否   |
| `apply_scene_operations` | 执行白名单场景操作，返回逐条结果与最新场景摘要                 | 是   |
| `save_blend_file`        | 保存当前文件，或另存副本到绝对路径                             | 是   |
| `export_gltf`            | 导出 GLB 到绝对路径                                            | 是   |
| `run_blender_python`     | 用户在 Blender 偏好设置中主动启用后执行 Python | 是   |
| `open_blender_editor`    | 手动打开场景界面                                              | 否   |

预览通过 `blender://preview/<id>` 资源返回，工具结果只携带引用与尺寸，模型上下文不包含位图。

### 白名单场景操作

`apply_scene_operations` 只接受以下操作：`rename_object`、`set_location`、`set_rotation`、`set_scale`、`set_visibility`、`assign_material`、`set_render_engine`、`set_active_object`。渲染引擎取值必须来自 Blender 当次报告的可用引擎列表。对象不存在或操作被拒绝时，结果中该条为 `applied: false` 并给出原因，不影响其余操作。

## 场景界面

扩展附带 MCP App，在对话中显示 Blender 场景：视口或相机预览、对象列表、选中对象的属性、材质列表。界面内可以刷新预览、切换预览来源、导出 PNG、切换对象可见性和设置活动对象。预览是位图，不能替代 `.blend` 的工程状态。

## 限制

- 只支持运行中的 Blender 会话。扩展不启动 Blender，也不支持无界面批处理。
- 不提供资产库搜索、模型生成、云端渲染或在线服务。
- 不打开 `.blend` 文件。文件由用户在 Blender 中打开，扩展读取当前会话。
- 不做最终渲染出图。`capture_viewport` 使用视口绘制；相机来源会临时切换到活动相机视角并在结束后恢复原视角，输出尺寸由请求参数控制；`export_gltf` 只导出几何与材质。
- `run_blender_python` 默认不可执行：必须由用户在 Blender「编辑 > 偏好设置 > OpenClaw Blender Bridge」中勾选「Allow arbitrary Python execution」。勾选后脚本以 Blender 进程的当前用户权限执行，可能读写本机文件、启动进程或访问网络；守卫不是沙箱。只在用户明确授权且确有必要时使用，普通场景修改优先使用白名单操作。取消勾选即可关闭执行权限。
- 写入操作不自动重放。结果不确定时先读取当前状态。
- 桥接使用回环套接字，Blender 处于模态对话框或渲染中时请求会超时。

## 验证状态

已验证：类型检查、构建、桥接协议与服务的自动测试、Blender 扩展包结构与 Python 源码编译、场景界面规范测试。尚未验证：真实 Blender 会话中的端到端操作、宿主内的来源与权限边界、交付包在干净环境中的首次启动。这些需要按[接入 checklist](../../../development/mcp-app-checklist.md)在匹配版本的宿主与 Blender 环境完成。
