---
name: scene-authoring
description: Build, edit and save 3D scenes with the offline 3D Studio. Read the current scene, run modeling scripts, verify the result and export models. 适用于 3D 建模、材质与动画设置、模型导入导出和工程保存。
---

# 3D Studio 场景创作

用户要建模、改场景、加材质或动画、导入导出模型，或要保存当前 3D 工程时，先确认目标场景、要做出的具体改动和要交付的结果。宿主提供的工具按实际 schema 提交参数，工具返回的场景描述是唯一依据。

## 按任务选择入口

| 任务 | 输入与下一步 | 返回内容 |
| --- | --- | --- |
| 了解当前场景 | 用 `studio_get_scene` 读取场景；需要单个物体的完整信息时用 `studio_get_object`。 | 物体、类型、变换、尺寸、材质、修改器和集合。 |
| 建模或改场景 | 用 `studio_run_script` 提交脚本，说明这次改动。脚本失败会回滚。 | 脚本执行结果和场景的变化摘要。 |
| 继续修改已打开的场景 | 在宿主已准入的 AppBridge 发现 `studio_snapshot`、`studio_apply`、`studio_query` 和 `studio_save`。 | 当前目标、内容戳和场景描述。 |
| 打开或查询已保存工程 | 从文档库取得目标 ID，用 `open_document` 打开，用 `list_documents`、`read_document` 或 `describe_project` 核对。 | 已保存工程的引用、版本和场景摘要。 |

用户说「当前场景」「接着改」时，先确认确切的活动编辑器。文档库只有已保存工程，没有活动场景目标；目标不可用时说明缺少的入口，等到目标明确后再操作。

## 建模与修改

1. 先读场景再动手：用 `studio_get_scene` 确认物体名称、层级和现有材质，用 `studio_get_object` 核对要改的那个物体。
2. 用脚本完成改动。脚本使用工作室的 `bpy` 风格接口：`bpy.ops.mesh.primitive_cube_add()` 添加图元，`bpy.context.active_object` 指向当前活动物体，`bpy.data.objects[名称]` 按名称取物体，`bpy.ops.object.transform_apply()` 应用变换。脚本里不要调用会打开交互对话框的操作（例如重命名弹窗），交互式操作会挂起脚本。
3. 一次提交完成一个可撤销的改动。脚本失败时工作室会回滚，不会留下改了一半的场景；读回执行结果确认失败原因后再改写脚本。
4. 改完用 `studio_get_scene` 复核：物体数量、名称、变换和尺寸应与预期一致。报告结果时说明实际改了什么，不要只说「已完成」。

## 保存与导出

- 保存当前工程时使用 `studio_save`（普通文档）或标题栏的保存按钮，工程写入本地文档库，保存的是完整工程文件。
- 更新已保存的文档时，先取最新 revision，再用 `expectedRevision` 调用 `save_document`；核对返回的 revision 与当前编辑器状态。
- 导出使用标题栏的导出菜单，可选 glTF、FBX、OBJ、STL、USD 等格式，文件通过宿主下载通道交付；需要伴随文件的格式只交付主文件。

## 边界

- 只使用 JavaScript 脚本接口。本扩展离线运行，Python 运行时没有随包提供，Python 脚本不可用。
- 工作室不访问网络，也不调用任何第三方模型服务；渲染与导出都在本机完成。
- 宿主集成（导入、启停、聊天内打开）由接入方在匹配版本的 OpenClaw 中验收。
