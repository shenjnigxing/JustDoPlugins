"""Scene collectors that turn Blender data into the plugin's normalized model.

Every value is plain JSON data: no `bpy` object ever leaves this module.
"""

import bpy

MAX_NAME_LENGTH = 255
MAX_MODIFIERS = 128
MAX_MATERIAL_SLOTS = 64
MAX_CUSTOM_PROPERTIES = 64
MAX_PROPERTY_VALUE_LENGTH = 512
MAX_NODE_TREE_NODES = 2000
MAX_COLLECTIONS = 256


def _vector(value):
    try:
        return {"x": float(value[0]), "y": float(value[1]), "z": float(value[2])}
    except (TypeError, IndexError, ValueError):
        return {"x": 0.0, "y": 0.0, "z": 0.0}


def _safe(value, fallback=None):
    try:
        return value()
    except Exception:
        return fallback


def _visible(obj):
    return bool(_safe(lambda: obj.visible_get(), True))


def _selected(obj):
    return bool(_safe(lambda: obj.select_get(), False))


def _active_object():
    view_layer = getattr(bpy.context, "view_layer", None)
    if view_layer is None:
        return None
    active = getattr(view_layer, "objects", None)
    if active is None:
        return None
    current = getattr(active, "active", None)
    return current


def _mesh_counts(obj):
    data = getattr(obj, "data", None)
    if data is None:
        return 0, 0
    vertices = getattr(data, "vertices", None)
    polygons = getattr(data, "polygons", None)
    return (
        int(len(vertices)) if vertices is not None else 0,
        int(len(polygons)) if polygons is not None else 0,
    )


def _material_names(obj):
    data = getattr(obj, "data", None)
    materials = getattr(data, "materials", None)
    if materials is None:
        return []
    names = []
    for material in list(materials)[:MAX_MATERIAL_SLOTS]:
        names.append(str(getattr(material, "name", "") or "")[:MAX_NAME_LENGTH])
    return names


def object_summary(obj):
    active = _active_object()
    vertex_count, polygon_count = _mesh_counts(obj)
    modifiers = getattr(obj, "modifiers", None)
    parent = getattr(obj, "parent", None)
    collections = []
    for collection in list(getattr(obj, "users_collection", []) or [])[:16]:
        collections.append(str(getattr(collection, "name", ""))[:MAX_NAME_LENGTH])
    dimensions = getattr(obj, "dimensions", None)
    return {
        "name": str(obj.name)[:MAX_NAME_LENGTH],
        "type": str(getattr(obj, "type", "UNKNOWN"))[:32],
        "visible": _visible(obj),
        "hiddenInRender": bool(getattr(obj, "hide_render", False)),
        "selected": _selected(obj),
        "active": active is not None and getattr(active, "name", None) == obj.name,
        "parent": str(parent.name)[:MAX_NAME_LENGTH] if parent is not None else None,
        "collections": collections,
        "location": _vector(getattr(obj, "location", (0.0, 0.0, 0.0))),
        "rotation": _vector(getattr(obj, "rotation_euler", (0.0, 0.0, 0.0))),
        "scale": _vector(getattr(obj, "scale", (1.0, 1.0, 1.0))),
        "dimensions": _vector(dimensions if dimensions is not None else (0.0, 0.0, 0.0)),
        "vertexCount": vertex_count,
        "polygonCount": polygon_count,
        "modifierCount": int(len(modifiers)) if modifiers is not None else 0,
        "materialNames": _material_names(obj),
    }


def object_detail(obj):
    detail = object_summary(obj)
    modifiers = []
    for modifier in list(getattr(obj, "modifiers", []) or [])[:MAX_MODIFIERS]:
        modifiers.append(
            {
                "name": str(getattr(modifier, "name", ""))[:MAX_NAME_LENGTH],
                "type": str(getattr(modifier, "type", ""))[:64],
                "enabled": bool(_safe(lambda: modifier.show_viewport, True)),
                "showInViewport": bool(_safe(lambda: modifier.show_viewport, True)),
            }
        )
    slots = []
    for material in _material_names(obj):
        slots.append({"name": material, "linked": False})
    properties = []
    for key in list(getattr(obj, "keys", []) or [])[:MAX_CUSTOM_PROPERTIES]:
        try:
            value = obj[key]
        except Exception:
            continue
        properties.append(
            {
                "key": str(key)[:MAX_NAME_LENGTH],
                "value": str(value)[:MAX_PROPERTY_VALUE_LENGTH],
            }
        )
    data = getattr(obj, "data", None)
    detail["modifiers"] = modifiers
    detail["materialSlots"] = slots
    detail["customProperties"] = properties
    detail["dataName"] = str(getattr(data, "name", ""))[:MAX_NAME_LENGTH] if data is not None else None
    return detail


def material_summary(material):
    node_tree = getattr(material, "node_tree", None)
    diffuse = getattr(material, "diffuse_color", (0.8, 0.8, 0.8, 1.0))
    colors = []
    for index in range(4):
        try:
            colors.append(min(1.0, max(0.0, float(diffuse[index]))))
        except Exception:
            colors.append(0.0)
    return {
        "name": str(material.name)[:MAX_NAME_LENGTH],
        "users": int(getattr(material, "users", 0)),
        "useNodes": bool(getattr(material, "use_nodes", False)),
        "nodeCount": int(len(node_tree.nodes)) if node_tree is not None else 0,
        "diffuse": colors,
    }


def _find_node_tree(name):
    for group in getattr(bpy.data, "node_groups", []):
        if group.name == name:
            return group, "geometry"
    for material in getattr(bpy.data, "materials", []):
        tree = getattr(material, "node_tree", None)
        if tree is not None and tree.name == name:
            return tree, "material"
    for world in getattr(bpy.data, "worlds", []):
        tree = getattr(world, "node_tree", None)
        if tree is not None and tree.name == name:
            return tree, "world"
    scene = getattr(bpy.context, "scene", None)
    tree = getattr(scene, "node_tree", None) if scene is not None else None
    if tree is not None and tree.name == name:
        return tree, "compositor"
    return None, None


def node_tree_summary(name):
    tree, kind = _find_node_tree(name)
    if tree is None:
        raise ValueError("No node tree named %s." % name)
    nodes = []
    links = []
    for node in list(tree.nodes)[:MAX_NODE_TREE_NODES]:
        nodes.append(
            {
                "name": str(node.name)[:MAX_NAME_LENGTH],
                "type": str(getattr(node, "bl_idname", ""))[:64],
                "enabled": not bool(getattr(node, "mute", False)),
                "inputs": [str(socket.name)[:MAX_NAME_LENGTH] for socket in list(node.inputs)[:32]],
                "outputs": [str(socket.name)[:MAX_NAME_LENGTH] for socket in list(node.outputs)[:32]],
            }
        )
    for link in list(getattr(tree, "links", []) or [])[:MAX_NODE_TREE_NODES]:
        try:
            links.append(
                {
                    "fromNode": str(link.from_node.name)[:MAX_NAME_LENGTH],
                    "fromSocket": str(link.from_socket.name)[:MAX_NAME_LENGTH],
                    "toNode": str(link.to_node.name)[:MAX_NAME_LENGTH],
                    "toSocket": str(link.to_socket.name)[:MAX_NAME_LENGTH],
                }
            )
        except Exception:
            continue
    return {
        "name": str(tree.name)[:MAX_NAME_LENGTH],
        "kind": kind or "unknown",
        "nodes": nodes,
        "links": links,
    }


def scene_summary():
    scene = getattr(bpy.context, "scene", None)
    if scene is None:
        raise RuntimeError("There is no active scene.")
    objects = list(getattr(scene, "objects", []) or [])
    active = _active_object()
    engines = []
    try:
        engines = [
            str(item.identifier)
            for item in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items
        ]
    except Exception:
        engines = [str(scene.render.engine)]
    collections = [
        str(child.name)[:MAX_NAME_LENGTH]
        for child in list(getattr(scene.collection, "children", []) or [])[:MAX_COLLECTIONS]
    ]
    return {
        "blenderVersion": str(bpy.app.version_string),
        "filePath": str(bpy.data.filepath) if bpy.data.filepath else None,
        "fileName": None if not bpy.data.filepath else str(bpy.data.filepath).rsplit("\\", 1)[-1][:MAX_NAME_LENGTH],
        "dirty": bool(bpy.data.is_dirty),
        "engine": str(scene.render.engine),
        "availableEngines": engines,
        "frameCurrent": int(scene.frame_current),
        "frameStart": int(scene.frame_start),
        "frameEnd": int(scene.frame_end),
        "objectCount": len(objects),
        "visibleObjectCount": sum(1 for obj in objects if _visible(obj)),
        "materialCount": int(len(getattr(bpy.data, "materials", []))),
        "collectionNames": collections,
        "activeObject": str(active.name)[:MAX_NAME_LENGTH] if active is not None else None,
    }


def objects_list(offset=0, limit=200):
    scene = getattr(bpy.context, "scene", None)
    if scene is None:
        raise RuntimeError("There is no active scene.")
    objects = sorted(list(getattr(scene, "objects", []) or []), key=lambda item: item.name)
    window = objects[offset: offset + limit]
    return {
        "objects": [object_summary(obj) for obj in window],
        "total": len(objects),
    }


def materials_list(offset=0, limit=200):
    materials = sorted(
        list(getattr(bpy.data, "materials", []) or []), key=lambda item: item.name
    )
    window = materials[offset: offset + limit]
    return {
        "materials": [material_summary(material) for material in window],
        "total": len(materials),
    }
