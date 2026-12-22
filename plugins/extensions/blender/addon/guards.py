"""Best-effort guard for explicitly enabled model-written Python.

This module is not a sandbox and must never be treated as a security boundary.
Python introspection, Blender APIs and unblocked modules can still reach local
resources. The add-on therefore disables arbitrary Python execution by default
and requires a user opt-in in its preferences. Whitelisted scene operations
remain the preferred interface for ordinary changes.
"""

import builtins

BLOCKED_MODULES = {
    "subprocess",
    "shutil",
    "socket",
    "multiprocessing",
    "ctypes",
    "pty",
    "http",
    "urllib",
    "requests",
    "telnetlib",
    "ftplib",
    "smtplib",
}

BLOCKED_BUILTINS = ("eval", "exec", "compile", "open", "input", "exit", "quit", "help")

MAX_CODE_BYTES = 200_000


class GuardError(RuntimeError):
    """Raised when a blocked operation is detected."""


def _blocked(name):
    def refuse(*_args, **_kwargs):
        raise GuardError(
            "Using %s is blocked by the bridge guard. "
            "Use the whitelisted scene operations instead." % name
        )

    return refuse


def guard_code(code):
    """Validate model-written Python before it runs inside Blender."""
    if not isinstance(code, str):
        raise GuardError("The code must be a string.")
    if len(code.encode("utf-8")) > MAX_CODE_BYTES:
        raise GuardError("The code exceeds the %d byte limit." % MAX_CODE_BYTES)

    real_import = builtins.__import__

    def guarded_import(name, *args, **kwargs):
        root = name.split(".")[0]
        if root in BLOCKED_MODULES:
            raise GuardError("Importing %s is blocked by the bridge guard." % root)
        return real_import(name, *args, **kwargs)

    namespace = dict(vars(builtins))
    namespace["__import__"] = guarded_import
    for name in BLOCKED_BUILTINS:
        namespace[name] = _blocked(name)
    return {"__builtins__": namespace}
