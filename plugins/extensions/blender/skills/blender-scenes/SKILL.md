---
name: blender-scenes
description: Inspect and edit the Blender scene that is open on this machine with the OpenClaw Blender extension. Use for scene summaries, object and material properties, node trees, viewport previews, whitelisted scene edits and saving the .blend file. 场景检查、对象与材质属性、节点树、视口预览、受控修改与保存。
---

# Blender 场景操作

Blender 扩展驱动的是用户本机已打开的 Blender 会话，Blender 窗口才是唯一的场景事实来源。
先确认桥接在线，再读取场景，然后才做修改。

## 开始之前

1. 用 `blender_status` 确认桥接可达，并核对 Blender 版本、当前文件与是否有未保存修改。
2. 桥接未运行时如实说明：需要用户在 Blender 中启用随扩展交付的 OpenClaw Blender Bridge 扩展，并在 3D 视图侧栏启动桥接。不要改用其他方式伪造场景数据。
3. 用 `describe_scene`、`list_objects`、`describe_object`、`list_materials`、`describe_node_tree` 读取现状，不要假设对象名、材质名或节点名。

## Blender 领域的常见陷阱

- 活动对象与选中对象不同：`active` 是唯一活动对象，`selected` 可以是多个。两者都要读。
- 修改器未应用时，顶点与面数是估算值；要精确数值先说明口径。
- 视口隐藏、渲染隐藏与集合排除是三套不同的可见性。`visible` 指视口可见性。
- 数据块有用户计数。被其他对象引用的材质或网格改名后仍然共享。
- 旋转为弧度，尺寸是未应用缩放的包围盒，场景单位由用户设置决定。
- 读取依赖图计算结果前需要刷新依赖图；本扩展的读取已经取当前值，但不要缓存旧读数。

## 修改与保存

1. 常规改动用 `apply_scene_operations`：重命名、改位置／旋转／缩放、改可见性、指定材质、切换渲染引擎、设置活动对象。一次调用只做一类改动，便于核对结果。
2. 操作返回 `applied: false` 时说明 Blender 拒绝了该操作，先读取当前状态再决定下一步，不要重复发送同一个操作。
3. 只有在白名单操作无法表达任务时才用 `run_blender_python`。先说明脚本会做什么，再执行；脚本以当前用户权限在 Blender 内运行，守卫只拦截进程控制、文件读写、动态求值与网络模块的导入，不是沙箱。
4. 修改后用 `capture_viewport` 取得视口或相机画面确认效果。预览是位图，不能替代工程状态。
5. 用户要求保存时用 `save_blend_file`：不带路径会覆盖当前文件，带绝对路径会另存副本。写入副本前先与用户确认目标目录。
6. 导出用 `export_gltf` 写 GLB 文件，它不会改变当前打开的 Blender 文件。

## 不确定的结果

Blender 可能被模态对话框阻塞，或处于渲染中。回包不确定时先读取当前状态再决定是否重做。
写操作不自动重放：同一次保存或导出只派发一次。
