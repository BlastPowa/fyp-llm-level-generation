"""Keep API credentials encrypted for the current Windows account with DPAPI."""
import ctypes
from ctypes import wintypes
import json
import os
from pathlib import Path
from uuid import uuid4

HEADER = b"PHASER_DPAPI_V1\0"


class Blob(ctypes.Structure):
    _fields_ = [("size", wintypes.DWORD), ("data", ctypes.POINTER(ctypes.c_ubyte))]


def crypt(data, decrypt=False):
    if os.name != "nt":
        raise OSError("Encrypted key storage requires Windows.")
    buffer = ctypes.create_string_buffer(data)
    source = Blob(len(data), ctypes.cast(buffer, ctypes.POINTER(ctypes.c_ubyte)))
    target = Blob()
    library = ctypes.WinDLL("crypt32", use_last_error=True)
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    function = library.CryptUnprotectData if decrypt else library.CryptProtectData
    function.restype = wintypes.BOOL
    function.argtypes = [ctypes.POINTER(Blob), ctypes.c_void_p, ctypes.c_void_p,
                         ctypes.c_void_p, ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(Blob)]
    kernel.LocalFree.argtypes = [ctypes.c_void_p]
    kernel.LocalFree.restype = ctypes.c_void_p
    if not function(ctypes.byref(source), None, None, None, None, 1, ctypes.byref(target)):
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        return ctypes.string_at(target.data, target.size)
    finally:
        kernel.LocalFree(ctypes.cast(target.data, ctypes.c_void_p))


class KeyStore:
    def __init__(self, provider, directory=None):
        directory = Path(directory) if directory is not None else (
            Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData" / "Local")) /
            "PhaserLevelPrototype" / "credentials")
        self.path = directory / (provider + ".dpapi")

    def load(self):
        if not self.path.exists():
            return {}
        data = self.path.read_bytes()
        if not data.startswith(HEADER):
            raise ValueError("Unsupported credential file.")
        value = json.loads(crypt(data[len(HEADER):], decrypt=True).decode("utf-8"))
        if not isinstance(value, dict) or not isinstance(value.get("key"), str) or not isinstance(value.get("model"), str):
            raise ValueError("Invalid credential file.")
        return value

    def save(self, key, model):
        data = HEADER + crypt(json.dumps({"key": key, "model": model}).encode("utf-8"))
        self.path.parent.mkdir(parents=True, exist_ok=True)
        temporary = self.path.with_name(self.path.name + "." + str(uuid4()) + ".tmp")
        try:
            temporary.write_bytes(data)
            os.replace(temporary, self.path)
        finally:
            temporary.unlink(missing_ok=True)

    def clear(self):
        self.path.unlink(missing_ok=True)
