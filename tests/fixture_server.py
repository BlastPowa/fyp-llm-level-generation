"""Runs the game with fixture replies for the browser checks. No provider is ever called.

Usage: python tests/fixture_server.py   (port 8872, or set FIXTURE_PORT)
"""
import os
from pathlib import Path
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).parent.parent / "server"))
from app import GameServer
from fixtures import fixture_transport
from providers import PROVIDERS


def serve_fixture():
    with tempfile.TemporaryDirectory(prefix="level-test-fixture-") as folder:
        port = int(os.environ.get("FIXTURE_PORT", "8872"))
        server = GameServer(("127.0.0.1", port), transport=fixture_transport, log_directory=folder,
                            credential_directory=Path(folder) / "credentials")
        server.api_keys = dict.fromkeys(PROVIDERS, "sk-fixture-only-no-live-access")
        server.call_limit = 500  # Fixture calls are free; the browser checks make many of them.
        print(f"OFFLINE FIXTURE SERVER http://127.0.0.1:{port} — no provider calls", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            server.server_close()


if __name__ == "__main__":
    serve_fixture()
