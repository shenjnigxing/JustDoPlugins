"""OpenClaw Blender bridge add-on.

The add-on owns the running Blender session. It publishes a loopback socket
that the OpenClaw Blender extension talks to, and it executes every request on
Blender's main thread.
"""

import bpy
from bpy.props import BoolProperty, IntProperty

from . import bridge

bl_info = {
    "name": "OpenClaw Blender Bridge",
    "author": "OpenClaw Plugins",
    "version": (0, 1, 0),
    "blender": (4, 2, 0),
    "location": "View3D > Sidebar > OpenClaw",
    "description": "Exposes the running Blender scene to the OpenClaw Blender extension",
    "category": "Scene",
}

DEFAULT_PORT = 9765


class BlenderBridgePreferences(bpy.types.AddonPreferences):
    bl_idname = __package__

    port: IntProperty(
        name="Port",
        description="Loopback port the bridge listens on",
        default=DEFAULT_PORT,
        min=1024,
        max=65535,
    )
    auto_start: BoolProperty(
        name="Start when Blender opens",
        description="Start the bridge as soon as the add-on is enabled",
        default=True,
    )
    allow_python_execution: BoolProperty(
        name="Allow arbitrary Python execution",
        description="Allow the OpenClaw extension to run Python in this Blender process. This is not sandboxed and runs with your user permissions.",
        default=False,
    )

    def draw(self, context):
        layout = self.layout
        layout.prop(self, "port")
        layout.prop(self, "auto_start")
        layout.prop(self, "allow_python_execution")
        if self.allow_python_execution:
            layout.label(text="Warning: Python runs with your user permissions", icon="ERROR")
        else:
            layout.label(text="Arbitrary Python execution is disabled by default")
        status = bridge.status()
        if status.get("running"):
            layout.label(text="Bridge running on port %s" % status.get("port"))
        else:
            layout.label(text="Bridge stopped")


class BLENDERBRIDGE_OT_start(bpy.types.Operator):
    bl_idname = "blender_bridge.start"
    bl_label = "Start the bridge"
    bl_options = {"REGISTER"}

    def execute(self, context):
        preferences = context.preferences.addons[__package__].preferences
        try:
            port = bridge.start(preferences.port)
        except Exception as error:
            self.report({"ERROR"}, "The bridge did not start: %s" % error)
            return {"CANCELLED"}
        self.report({"INFO"}, "The Blender bridge listens on 127.0.0.1:%s" % port)
        return {"FINISHED"}


class BLENDERBRIDGE_OT_stop(bpy.types.Operator):
    bl_idname = "blender_bridge.stop"
    bl_label = "Stop the bridge"
    bl_options = {"REGISTER"}

    def execute(self, context):
        bridge.stop()
        self.report({"INFO"}, "The Blender bridge stopped")
        return {"FINISHED"}


class BLENDERBRIDGE_PT_status(bpy.types.Panel):
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "OpenClaw"
    bl_label = "Blender Bridge"

    def draw(self, context):
        layout = self.layout
        status = bridge.status()
        if status.get("running"):
            layout.label(text="Listening on 127.0.0.1:%s" % status.get("port"))
            layout.operator(BLENDERBRIDGE_OT_stop.bl_idname)
        else:
            layout.label(text="The bridge is stopped")
            layout.operator(BLENDERBRIDGE_OT_start.bl_idname)


_classes = (
    BlenderBridgePreferences,
    BLENDERBRIDGE_OT_start,
    BLENDERBRIDGE_OT_stop,
    BLENDERBRIDGE_PT_status,
)

_timer = None


def _timer_registered():
    return _timer is not None


def register():
    global _timer
    for klass in _classes:
        bpy.utils.register_class(klass)
    if not _timer_registered():
        _timer = bpy.app.timers.register(bridge._pump, first_interval=0.05, persistent=True)
    preferences = bpy.context.preferences.addons.get(__package__)
    if preferences is not None and preferences.preferences.auto_start:
        try:
            bridge.start(preferences.preferences.port)
        except Exception:
            pass


def unregister():
    global _timer
    bridge.stop()
    if _timer is not None:
        try:
            bpy.app.timers.unregister(_timer)
        except Exception:
            pass
        _timer = None
    for klass in reversed(_classes):
        try:
            bpy.utils.unregister_class(klass)
        except Exception:
            pass
