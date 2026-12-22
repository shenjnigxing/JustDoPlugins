"""Loopback socket bridge that lets the MCP server drive the running Blender.

The add-on owns the scene. Every request is executed on Blender's main thread
through a timer, so no `bpy` call ever runs on the socket thread.
"""

import getpass
import json
import os
import queue
import secrets
import socket
import tempfile
import threading
import time

import bpy

from . import scene as scene_module
from .guards import GuardError, guard_code

PROTOCOL_VERSION = 1
ADDON_VERSION = "0.1.0"
MAX_FRAME_BYTES = 12 * 1024 * 1024
CONNECT_TIMEOUT_SECONDS = 120
SOCKET_POLL_SECONDS = 0.25
TIMER_INTERVAL_SECONDS = 0.05

_state = {
    "server": None,
    "thread": None,
    "token": None,
    "startedAt": None,
    "stop": threading.Event(),
    "jobs": queue.Queue(),
}


def _descriptor_path():
    user = "user"
    try:
        user = getpass.getuser()
    except Exception:
        user = "user"
    safe = "".join(char if char.isalnum() or char in "._-" else "_" for char in user)[:64]
    return os.path.join(tempfile.gettempdir(), "blender-bridge-%s.json" % (safe or "user"))


def _publish_descriptor(port):
    descriptor = {
        "version": 1,
        "port": int(port),
        "token": _state["token"],
        "startedAt": _state["startedAt"],
        "pid": os.getpid(),
    }
    path = _descriptor_path()
    with open(path, "w", encoding="utf-8") as handle:
        json.dump(descriptor, handle)
    return path


def _remove_descriptor(path):
    try:
        os.remove(path)
    except OSError:
        pass


def _run_on_main_thread(command, params):
    """Execute one command on Blender's main thread and wait for the result."""
    job = {"event": threading.Event(), "result": None, "error": None}
    _state["jobs"].put((command, params, job))
    if not job["event"].wait(CONNECT_TIMEOUT_SECONDS):
        raise TimeoutError("Blender did not process the request in time.")
    if job["error"] is not None:
        raise job["error"]
    return job["result"]


def _pump():
    """Timer callback. Executes queued jobs on the main thread."""
    while True:
        try:
            command, params, job = _state["jobs"].get_nowait()
        except queue.Empty:
            break
        try:
            job["result"] = _dispatch(command, params)
            job["error"] = None
        except Exception as error:
            job["result"] = None
            job["error"] = error
        job["event"].set()
    return TIMER_INTERVAL_SECONDS


def _find_object(name):
    obj = getattr(bpy.data.objects, "get", lambda key: None)(name)
    if obj is None:
        raise ValueError("No object named %s." % name)
    return obj


def _apply_operation(operation):
    kind = operation.get("type")
    if kind == "rename_object":
        obj = _find_object(operation["name"])
        previous = obj.name
        obj.name = operation["newName"]
        return True, "Renamed %s to %s." % (previous, obj.name)
    if kind == "set_location":
        obj = _find_object(operation["name"])
        obj.location = (
            float(operation["location"]["x"]),
            float(operation["location"]["y"]),
            float(operation["location"]["z"]),
        )
        return True, "Moved %s." % obj.name
    if kind == "set_rotation":
        obj = _find_object(operation["name"])
        obj.rotation_euler = (
            float(operation["rotation"]["x"]),
            float(operation["rotation"]["y"]),
            float(operation["rotation"]["z"]),
        )
        return True, "Rotated %s." % obj.name
    if kind == "set_scale":
        obj = _find_object(operation["name"])
        obj.scale = (
            float(operation["scale"]["x"]),
            float(operation["scale"]["y"]),
            float(operation["scale"]["z"]),
        )
        return True, "Scaled %s." % obj.name
    if kind == "set_visibility":
        obj = _find_object(operation["name"])
        obj.hide_viewport = not bool(operation["visible"])
        obj.hide_render = not bool(operation["visible"])
        return True, "Changed visibility of %s." % obj.name
    if kind == "assign_material":
        obj = _find_object(operation["name"])
        material = getattr(bpy.data.materials, "get", lambda key: None)(operation["material"])
        if material is None:
            raise ValueError("No material named %s." % operation["material"])
        data = getattr(obj, "data", None)
        if data is None or not hasattr(data, "materials"):
            raise ValueError("%s has no material slots." % obj.name)
        if not data.materials:
            data.materials.append(material)
        else:
            data.materials[0] = material
        return True, "Assigned %s to %s." % (material.name, obj.name)
    if kind == "set_render_engine":
        scene = bpy.context.scene
        engine = str(operation["engine"])
        available = [
            str(item.identifier)
            for item in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items
        ]
        if engine not in available:
            raise ValueError(
                "Unknown render engine %s. Available: %s." % (engine, ", ".join(available))
            )
        scene.render.engine = engine
        return True, "Set the render engine to %s." % engine
    if kind == "set_active_object":
        obj = _find_object(operation["name"])
        for other in bpy.context.view_layer.objects:
            other.select_set(False)
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        return True, "Made %s active." % obj.name
    raise ValueError("Unknown scene operation %s." % kind)


def _apply_operations(operations):
    results = []
    for operation in operations or []:
        try:
            applied, message = _apply_operation(operation)
            results.append({"operation": operation, "applied": True, "message": message})
        except Exception as error:
            results.append(
                {"operation": operation, "applied": False, "message": str(error)[:1024]}
            )
    return results


def _capture_viewport(source, width, height):
    import base64

    if source not in ("viewport", "camera"):
        raise ValueError("The preview source must be viewport or camera.")
    try:
        width = int(width)
        height = int(height)
    except (TypeError, ValueError):
        raise ValueError("Preview width and height must be integers.")
    if not 64 <= width <= 1600 or not 64 <= height <= 1600:
        raise ValueError("Preview width and height must be between 64 and 1600 pixels.")

    scene = bpy.context.scene
    if source == "camera" and scene.camera is None:
        raise RuntimeError("The active scene has no camera to capture.")
    window = None
    windows = getattr(bpy.context.window_manager, "windows", None)
    if windows:
        window = windows[0]
    area = None
    region = None
    if window is not None:
        for candidate in getattr(window.screen, "areas", []):
            if candidate.type == "VIEW_3D":
                area = candidate
                for item in candidate.regions:
                    if item.type == "WINDOW":
                        region = item
                break
    if area is None or region is None:
        raise RuntimeError("No 3D viewport is available for the capture.")

    render = scene.render
    previous = (
        render.resolution_x,
        render.resolution_y,
        render.resolution_percentage,
        render.filepath,
        render.image_settings.file_format,
    )
    region_3d = getattr(getattr(area, "spaces", None), "active", None)
    region_3d = getattr(region_3d, "region_3d", None)
    previous_perspective = getattr(region_3d, "view_perspective", None)
    descriptor, path = tempfile.mkstemp(prefix="blender-bridge-preview-", suffix=".png")
    os.close(descriptor)
    payload = b""
    try:
        render.resolution_x = int(width)
        render.resolution_y = int(height)
        render.resolution_percentage = 100
        render.image_settings.file_format = "PNG"
        render.filepath = path
        if source == "camera" and region_3d is not None:
            region_3d.view_perspective = "CAMERA"
        with bpy.context.temp_override(window=window, area=area, region=region, scene=scene):
            bpy.ops.render.opengl(write_still=True)
        with open(path, "rb") as handle:
            payload = handle.read()
    finally:
        if region_3d is not None and previous_perspective is not None:
            region_3d.view_perspective = previous_perspective
        (
            render.resolution_x,
            render.resolution_y,
            render.resolution_percentage,
            render.filepath,
            render.image_settings.file_format,
        ) = previous
        try:
            os.remove(path)
        except OSError:
            pass
    if not payload:
        raise RuntimeError("The viewport capture produced no image.")
    return {
        "source": source,
        "width": int(width),
        "height": int(height),
        "mimeType": "image/png",
        "data": base64.b64encode(payload).decode("ascii"),
        "bytes": len(payload),
    }


def _save_file(path):
    if path:
        target = os.path.abspath(os.path.expanduser(str(path)))
        directory = os.path.dirname(target)
        if not os.path.isdir(directory):
            raise ValueError("The target directory does not exist: %s" % directory)
        bpy.ops.wm.save_as_mainfile(filepath=target, copy=True)
        return {"path": target, "saved": True}
    if not bpy.data.filepath:
        raise ValueError("The scene has no file path yet. Pass an explicit path.")
    bpy.ops.wm.save_mainfile()
    return {"path": str(bpy.data.filepath), "saved": True}


def _export_gltf(path):
    target = os.path.abspath(os.path.expanduser(str(path)))
    directory = os.path.dirname(target)
    if not os.path.isdir(directory):
        raise ValueError("The target directory does not exist: %s" % directory)
    try:
        bpy.ops.export_scene.gltf(filepath=target, export_format="GLB")
    except Exception:
        try:
            bpy.ops.preferences.addon_enable(module="io_scene_gltf2")
            bpy.ops.export_scene.gltf(filepath=target, export_format="GLB")
        except Exception as error:
            raise RuntimeError("The glTF exporter is unavailable: %s" % error)
    return {"path": target, "exported": True}


def _run_python(code):
    namespace = guard_code(code)
    namespace["__name__"] = "blender_bridge_exec"
    namespace["result"] = None
    exec(compile(code, "<blender-bridge>", "exec"), namespace)  # noqa: S102
    return {"result": namespace.get("result")}


def _dispatch(command, params):
    if command == "ping":
        return {
            "blenderVersion": str(bpy.app.version_string),
            "addonVersion": ADDON_VERSION,
            "protocolVersion": PROTOCOL_VERSION,
            "startedAt": _state["startedAt"],
        }
    if command == "scene_summary":
        return scene_module.scene_summary()
    if command == "objects_list":
        return scene_module.objects_list(
            int(params.get("offset", 0)), int(params.get("limit", 200))
        )
    if command == "object_detail":
        return scene_module.object_detail(_find_object(params.get("name", "")))
    if command == "materials_list":
        return scene_module.materials_list(
            int(params.get("offset", 0)), int(params.get("limit", 200))
        )
    if command == "node_tree_summary":
        return scene_module.node_tree_summary(params.get("name", ""))
    if command == "capture_viewport":
        return _capture_viewport(
            params.get("source", "viewport"),
            int(params.get("width", 960)),
            int(params.get("height", 600)),
        )
    if command == "apply_operations":
        return {"results": _apply_operations(params.get("operations", []))}
    if command == "save_file":
        return _save_file(params.get("path"))
    if command == "export_gltf":
        return _export_gltf(params.get("path", ""))
    if command == "run_python":
        addon = bpy.context.preferences.addons.get(__package__)
        preferences = getattr(addon, "preferences", None) if addon else None
        if preferences is None or not getattr(preferences, "allow_python_execution", False):
            raise PermissionError(
                "Arbitrary Python execution is disabled. Enable 'Allow arbitrary Python execution' "
                "in the Blender add-on preferences only if you understand that scripts run with "
                "your user permissions and are not sandboxed."
            )
        try:
            return _run_python(params.get("code", ""))
        except GuardError as error:
            raise RuntimeError(str(error))
    raise ValueError("Unknown bridge command %s." % command)


def _respond(connection, payload):
    try:
        connection.sendall((json.dumps(payload) + "\n").encode("utf-8"))
    except OSError:
        pass


def _handle_connection(connection):
    buffer = b""
    try:
        connection.settimeout(SOCKET_POLL_SECONDS)
        while True:
            try:
                chunk = connection.recv(65536)
            except socket.timeout:
                # An idle client keeps its connection open.
                continue
            if not chunk:
                break
            buffer += chunk
            if len(buffer) > MAX_FRAME_BYTES:
                _respond(
                    connection,
                    {
                        "id": "00000000-0000-0000-0000-000000000000",
                        "version": PROTOCOL_VERSION,
                        "ok": False,
                        "error": {"code": "FRAME_TOO_LARGE", "message": "Oversized frame."},
                    },
                )
                break
            while b"\n" in buffer:
                line, buffer = buffer.split(b"\n", 1)
                text = line.strip()
                if not text:
                    continue
                try:
                    request = json.loads(text.decode("utf-8"))
                except Exception:
                    continue
                identifier = str(request.get("id", ""))
                if request.get("token") != _state["token"]:
                    _respond(
                        connection,
                        {
                            "id": identifier,
                            "version": PROTOCOL_VERSION,
                            "ok": False,
                            "error": {
                                "code": "UNAUTHORIZED",
                                "message": "The bridge token does not match.",
                            },
                        },
                    )
                    continue
                try:
                    result = _run_on_main_thread(
                        str(request.get("command", "")), request.get("params", {}) or {}
                    )
                    _respond(
                        connection,
                        {
                            "id": identifier,
                            "version": PROTOCOL_VERSION,
                            "ok": True,
                            "result": result,
                        },
                    )
                except Exception as error:
                    _respond(
                        connection,
                        {
                            "id": identifier,
                            "version": PROTOCOL_VERSION,
                            "ok": False,
                            "error": {
                                "code": type(error).__name__,
                                "message": str(error)[:4096],
                            },
                        },
                    )
    except OSError:
        pass
    finally:
        try:
            connection.close()
        except OSError:
            pass


def _serve(port):
    server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    server.bind(("127.0.0.1", int(port)))
    server.listen(8)
    server.settimeout(SOCKET_POLL_SECONDS)
    _state["server"] = server
    _state["token"] = secrets.token_urlsafe(32)
    _state["startedAt"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    path = _publish_descriptor(server.getsockname()[1])
    try:
        while not _state["stop"].is_set():
            try:
                connection, _address = server.accept()
            except socket.timeout:
                continue
            except OSError:
                break
            thread = threading.Thread(
                target=_handle_connection, args=(connection,), daemon=True
            )
            thread.start()
    finally:
        _remove_descriptor(path)
        try:
            server.close()
        except OSError:
            pass


def start(port=9765):
    """Start the loopback bridge and return the published port."""
    if _state["thread"] is not None and _state["thread"].is_alive():
        return _state["server"].getsockname()[1]
    _state["stop"].clear()
    _state["jobs"] = queue.Queue()
    thread = threading.Thread(target=_serve, args=(int(port),), daemon=True)
    thread.start()
    _state["thread"] = thread
    for _attempt in range(100):
        if _state["server"] is not None:
            return _state["server"].getsockname()[1]
        time.sleep(0.05)
    raise RuntimeError("The Blender bridge did not start.")


def stop():
    _state["stop"].set()
    server = _state["server"]
    if server is not None:
        try:
            server.close()
        except OSError:
            pass
    _state["server"] = None
    thread = _state["thread"]
    _state["thread"] = None
    _state["token"] = None
    if thread is not None and thread.is_alive():
        thread.join(timeout=2.0)
    return True


def is_running():
    thread = _state["thread"]
    return thread is not None and thread.is_alive() and _state["server"] is not None


def status():
    if not is_running():
        return {"running": False, "port": None, "protocolVersion": PROTOCOL_VERSION}
    return {
        "running": True,
        "port": int(_state["server"].getsockname()[1]),
        "protocolVersion": PROTOCOL_VERSION,
        "startedAt": _state["startedAt"],
    }
