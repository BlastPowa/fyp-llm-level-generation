"""The local server: serves the game, calls the models, checks the replies and keeps a record."""
import argparse
import os
from pathlib import Path
import threading
import webbrowser
from http.server import ThreadingHTTPServer
from handler import GameHandler, ROOT
from key_store import KeyStore
from providers import PROVIDERS, provider_for

# Saved runs go next to the repository folder, not inside it.
RUNS = ROOT.parent / "level-generation-runs"


class GameServer(ThreadingHTTPServer):
    """The server and what it remembers between requests: keys, chosen model and the call count."""
    daemon_threads = True

    def __init__(self, address, transport=None, log_directory=RUNS, credential_directory=None):
        super().__init__(address, GameHandler)
        self.transport = transport
        self.log_directory = Path(log_directory)
        self.lock = threading.Lock()
        self.inflight = False
        self.calls = 0
        self.call_limit = 20
        self.key_stores = {}
        self.api_keys = {}
        self.key_saved = {}
        self.storage_errors = {}
        self.model = None
        for name in PROVIDERS:
            self.load_key(name, credential_directory)
        if self.model is None:
            self.model = PROVIDERS["claude"]["model"]

    def load_key(self, name, credential_directory):
        """Load one provider's key."""
        config = PROVIDERS[name]
        self.key_stores[name] = KeyStore(name, credential_directory)
        self.storage_errors[name] = ""
        try:
            saved = self.key_stores[name].load()
        except (OSError, ValueError):
            saved = {}
            self.storage_errors[name] = "The encrypted key could not be read. Save it again."
        self.api_keys[name] = os.environ.get(config["key_env"], "").strip() or saved.get("key", "")
        self.key_saved[name] = bool(saved.get("key")) and self.api_keys[name] == saved.get("key")
        model = os.environ.get(config["model_env"], saved.get("model", ""))
        if self.model is None and self.api_keys[name] and provider_for(model):
            self.model = model

    def connection(self):
        """What the page needs to know about the keys."""
        provider = provider_for(self.model)
        providers = []
        models = []
        for name, config in PROVIDERS.items():
            providers.append({"id": name, "name": config["name"], "configured": bool(self.api_keys[name]),
                              "key_saved": self.key_saved[name], "storage_error": self.storage_errors[name],
                              "key_hint": config["key_hint"]})
            for choice in config["models"]:
                model = dict(choice)
                model["provider"] = name
                model["provider_name"] = config["name"]
                models.append(model)
        return {"configured": bool(provider and self.api_keys.get(provider)), "model": self.model,
                "provider": provider, "provider_name": PROVIDERS[provider]["name"] if provider else "",
                "key_saved": bool(provider and self.key_saved[provider]),
                "providers": providers, "models": models}


def serve(port):
    """Serve on one port until Ctrl+C."""
    with GameServer(("127.0.0.1", port)) as server:
        print(f"Play at http://127.0.0.1:{server.server_port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


def start_game():
    """Serve on the first free port from 8765 to 8785 and open the game in the browser."""
    server = None
    for port in range(8765, 8786):
        try:
            server = GameServer(("127.0.0.1", port))
            break
        except OSError:
            continue
    if server is None:
        raise SystemExit("Could not find an available local port between 8765 and 8785.")
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    url = f"http://127.0.0.1:{server.server_port}/"
    print(f"Play here: {url}\nKeep this window open while playing. Press Ctrl+C to stop.")
    webbrowser.open(url)
    try:
        thread.join()
    except KeyboardInterrupt:
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int)
    port = parser.parse_args().port
    if port is None:
        start_game()
    else:
        serve(port)
