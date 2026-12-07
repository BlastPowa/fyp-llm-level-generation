"""Keeps each API key in an encrypted file that only the current Windows account can read."""
import ctypes
from ctypes import wintypes
import json
import os
from pathlib import Path
from uuid import uuid4

# Every key file starts with this marker, so other files are never mistaken for a key file.
HEADER = b"PHASER_DPAPI_V1\0"
# Tells Windows never to show a prompt while encrypting or decrypting.
NO_PROMPT = 1


class Blob(ctypes.Structure):
    """The DATA_BLOB structure DPAPI uses for its input and output: a size and a pointer to the bytes."""
    _fields_ = [("size", wintypes.DWORD), ("data", ctypes.POINTER(ctypes.c_ubyte))]


def crypt(data, decrypt=False):
    """Encrypt bytes for the current Windows user, or decrypt them when decrypt is True."""
    if os.name != "nt":
        raise OSError("Encrypted key storage requires Windows.")
    crypt32 = ctypes.WinDLL("crypt32", use_last_error=True)
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    if decrypt:
        function = crypt32.CryptUnprotectData
    else:
        function = crypt32.CryptProtectData
    function.restype = wintypes.BOOL
    function.argtypes = [ctypes.POINTER(Blob), ctypes.c_void_p, ctypes.c_void_p,
                         ctypes.c_void_p, ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(Blob)]
    kernel32.LocalFree.argtypes = [ctypes.c_void_p]
    kernel32.LocalFree.restype = ctypes.c_void_p
    buffer = ctypes.create_string_buffer(data)
    source = Blob(len(data), ctypes.cast(buffer, ctypes.POINTER(ctypes.c_ubyte)))
    target = Blob()
    if not function(ctypes.byref(source), None, None, None, None, NO_PROMPT, ctypes.byref(target)):
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        return ctypes.string_at(target.data, target.size)
    finally:
        kernel32.LocalFree(ctypes.cast(target.data, ctypes.c_void_p))


class KeyStore:
    """The encrypted key file of one provider."""

    def __init__(self, provider, directory=None):
        if directory is None:
            local = os.environ.get("LOCALAPPDATA", Path.home() / "AppData" / "Local")
            directory = Path(local) / "PhaserLevelPrototype" / "credentials"
        self.path = Path(directory) / (provider + ".dpapi")

    def load(self):
        """The saved key and model, or an empty dict if nothing is saved."""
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
