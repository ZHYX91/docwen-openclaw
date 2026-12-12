"""Own each Windows acceptance command and its descendants with a private Job."""

import ctypes
from ctypes import wintypes as win
from contextlib import contextmanager
import subprocess
import sys
import time


# Bootstrap cannot start Node before its process handle is assigned to the Job.
_GATE = """
import subprocess, sys
if sys.stdin.buffer.read(1) != b'A':
    sys.exit(125)
sys.exit(subprocess.call(sys.argv[1:], stdin=subprocess.DEVNULL))
"""
STOP_CODE = 86


class _BasicLimits(ctypes.Structure):
    _fields_ = [
        ("per_process", ctypes.c_int64), ("per_job", ctypes.c_int64),
        ("flags", win.DWORD), ("minimum", ctypes.c_size_t), ("maximum", ctypes.c_size_t),
        ("active", win.DWORD), ("affinity", ctypes.c_size_t),
        ("priority", win.DWORD), ("scheduling", win.DWORD),
    ]


class _ExtendedLimits(ctypes.Structure):
    _fields_ = [
        ("basic", _BasicLimits), ("io_counters", ctypes.c_uint64 * 6),
        ("memory_limits_and_peaks", ctypes.c_size_t * 4),
    ]


class _Accounting(ctypes.Structure):
    _fields_ = [
        ("times", ctypes.c_int64 * 4), ("faults", win.DWORD), ("total", win.DWORD),
        ("active", win.DWORD), ("terminated", win.DWORD),
    ]


def _api(name, result, *arguments):
    function = getattr(ctypes.WinDLL("kernel32", use_last_error=True), name)
    function.restype = result
    function.argtypes = arguments
    return function


def _ok(value):
    if not value:
        raise ctypes.WinError(ctypes.get_last_error())
    return value


@contextmanager
def _private_job():
    create = _api("CreateJobObjectW", win.HANDLE, win.LPVOID, win.LPCWSTR)
    close = _api("CloseHandle", win.BOOL, win.HANDLE)
    configure = _api("SetInformationJobObject", win.BOOL, win.HANDLE, win.INT, win.LPVOID, win.DWORD)
    job = _ok(create(None, None))
    try:
        limits = _ExtendedLimits()
        limits.basic.flags = 0x2000  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        _ok(configure(job, 9, ctypes.byref(limits), ctypes.sizeof(limits)))
        yield job
    finally:
        _ok(close(job))


def _stop(job):
    terminate = _api("TerminateJobObject", win.BOOL, win.HANDLE, win.UINT)
    query = _api("QueryInformationJobObject", win.BOOL, win.HANDLE, win.INT, win.LPVOID,
                 win.DWORD, ctypes.POINTER(win.DWORD))
    counts = _Accounting()
    _ok(terminate(job, STOP_CODE))
    deadline = time.monotonic() + 20
    while True:
        _ok(query(job, 1, ctypes.byref(counts), ctypes.sizeof(counts), None))
        if counts.total and not counts.active:
            return
        if time.monotonic() >= deadline:
            raise TimeoutError("Gateway Job did not reach zero active processes")
        time.sleep(0.025)


@contextmanager
def owned_process(command, **options):
    if sys.platform != "win32":
        with subprocess.Popen(command, stdin=subprocess.DEVNULL, **options) as process:
            try:
                yield process
            finally:
                if process.poll() is None:
                    process.terminate()
                try:
                    process.wait(timeout=20)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()
                    raise
        return

    assign = _api("AssignProcessToJobObject", win.BOOL, win.HANDLE, win.HANDLE)
    with subprocess.Popen(
        [sys.executable, "-I", "-S", "-c", _GATE, *command],
        stdin=subprocess.PIPE, creationflags=subprocess.CREATE_NO_WINDOW, **options,
    ) as process, _private_job() as job:
        # CPython's original process handle, never a fresh lookup by PID.
        # A failed assignment closes stdin without granting the startup byte.
        _ok(assign(job, int(process._handle)))
        try:
            process.stdin.write(b"A")
            process.stdin.close()
            process.stdin = None
            yield process
        finally:
            _stop(job)
            process.wait(timeout=20)


def run_command(command, *, timeout, **options):
    with owned_process(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE, **options) as process:
        stdout, stderr = process.communicate(timeout=timeout)
        return subprocess.CompletedProcess(command, process.returncode,
                                           stdout.decode("utf-8", "replace"), stderr.decode("utf-8", "replace"))
