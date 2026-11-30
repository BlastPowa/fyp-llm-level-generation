"""Run the Phaser game and Claude endpoint locally."""
from server import GameServer
import threading
import webbrowser

server = None
for port in range(8765, 8786):
    try:
        server = GameServer(('127.0.0.1', port))
        break
    except OSError:
        continue
if server is None:
    raise SystemExit('Could not find an available local port between 8765 and 8785.')
thread = threading.Thread(target=server.serve_forever, daemon=True)
thread.start()
url = f'http://127.0.0.1:{server.server_port}/'
print(f'Play here: {url}\nKeep this window open while playing. Press Ctrl+C to stop.')
webbrowser.open(url)
try:
    thread.join()
except KeyboardInterrupt:
    server.shutdown()
    server.server_close()
