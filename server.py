"""
Masjid Namaz Clock - Backend Server
====================================
Serves the Masjid Namaz Clock web app and Digital Board display,
and keeps prayer timings synchronized via data.json.

Usage:
  python server.py

Endpoints:
  GET  /api/timings              -> All masjids' timings
  GET  /api/timings/<masjid_id>  -> Timings for one masjid
  POST /api/timings/<masjid_id>  -> Save updated timings for one masjid
  POST /api/reset/<masjid_id>    -> Reset one masjid to default timings
"""

import copy
import http.server
import json
import os
import socket
import threading

PORT = int(os.environ.get("PORT", "8080"))
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_FILE = os.environ.get("DATA_FILE", os.path.join(BASE_DIR, "data.json"))
DATA_LOCK = threading.Lock()

DEFAULT_DATA = {
    "masjid-e-bilal": {
        "fajr": {"azaan": "05:15", "prayer": "05:45"},
        "zuhr": {"azaan": "13:00", "prayer": "13:30"},
        "asr": {"azaan": "16:30", "prayer": "17:00"},
        "maghrib": {"azaan": "18:10", "prayer": "18:15"},
        "isha": {"azaan": "19:30", "prayer": "20:00"},
        "seher": {"start": "04:30", "end": "05:10"},
        "iftar": "18:10",
    },
    "masjid-e-quba": {
        "fajr": {"azaan": "05:10", "prayer": "05:40"},
        "zuhr": {"azaan": "13:05", "prayer": "13:35"},
        "asr": {"azaan": "16:35", "prayer": "17:05"},
        "maghrib": {"azaan": "18:12", "prayer": "18:17"},
        "isha": {"azaan": "19:35", "prayer": "20:05"},
        "seher": {"start": "04:25", "end": "05:05"},
        "iftar": "18:12",
    },
    "masjid-e-amina": {
        "fajr": {"azaan": "05:20", "prayer": "05:50"},
        "zuhr": {"azaan": "13:10", "prayer": "13:40"},
        "asr": {"azaan": "16:25", "prayer": "16:55"},
        "maghrib": {"azaan": "18:08", "prayer": "18:13"},
        "isha": {"azaan": "19:40", "prayer": "20:10"},
        "seher": {"start": "04:35", "end": "05:15"},
        "iftar": "18:08",
    },
    "masjid-e-madinah": {
        "fajr": {"azaan": "05:12", "prayer": "05:42"},
        "zuhr": {"azaan": "13:00", "prayer": "13:30"},
        "asr": {"azaan": "16:30", "prayer": "17:00"},
        "maghrib": {"azaan": "18:15", "prayer": "18:20"},
        "isha": {"azaan": "19:45", "prayer": "20:15"},
        "seher": {"start": "04:28", "end": "05:08"},
        "iftar": "18:15",
    },
    "masjid-e-sadiq-ul-ameen": {
        "fajr": {"azaan": "05:18", "prayer": "05:48"},
        "zuhr": {"azaan": "13:05", "prayer": "13:35"},
        "asr": {"azaan": "16:28", "prayer": "16:58"},
        "maghrib": {"azaan": "18:10", "prayer": "18:15"},
        "isha": {"azaan": "19:35", "prayer": "20:05"},
        "seher": {"start": "04:32", "end": "05:12"},
        "iftar": "18:10",
    },
    "masjid-e-kaunain": {
        "fajr": {"azaan": "05:15", "prayer": "05:45"},
        "zuhr": {"azaan": "13:00", "prayer": "13:30"},
        "asr": {"azaan": "16:30", "prayer": "17:00"},
        "maghrib": {"azaan": "18:12", "prayer": "18:17"},
        "isha": {"azaan": "19:30", "prayer": "20:00"},
        "seher": {"start": "04:30", "end": "05:10"},
        "iftar": "18:12",
    },
}


def load_data():
    """Load prayer timings from data.json, creating defaults if missing."""
    with DATA_LOCK:
        if os.path.exists(DATA_FILE):
            try:
                with open(DATA_FILE, "r", encoding="utf-8") as f:
                    data = json.load(f)
                # Ensure any missing masjid keys are populated
                updated = False
                for key, val in DEFAULT_DATA.items():
                    if key not in data:
                        data[key] = copy.deepcopy(val)
                        updated = True
                if updated:
                    _write_data_unlocked(data)
                return data
            except (json.JSONDecodeError, OSError):
                pass
        data = copy.deepcopy(DEFAULT_DATA)
        _write_data_unlocked(data)
        return data


def _write_data_unlocked(data):
    """Persist prayer timings atomically to data.json (caller holds DATA_LOCK)."""
    parent_dir = os.path.dirname(DATA_FILE)
    if parent_dir:
        os.makedirs(parent_dir, exist_ok=True)
    tmp_path = DATA_FILE + ".tmp"
    with open(tmp_path, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
    os.replace(tmp_path, DATA_FILE)


def save_data(data):
    """Thread-safe save of all timings to data.json."""
    with DATA_LOCK:
        _write_data_unlocked(data)


def get_local_ip():
    """Detect LAN IP address so digital boards on the same Wi-Fi can connect."""
    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.connect(("8.8.8.8", 80))
        ip = sock.getsockname()[0]
        sock.close()
        return ip
    except OSError:
        return "127.0.0.1"


class NamazHandler(http.server.SimpleHTTPRequestHandler):
    """HTTP handler serving static files, PWA assets, and prayer timing sync API."""

    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".html": "text/html; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".js": "application/javascript; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".webmanifest": "application/manifest+json; charset=utf-8",
        ".png": "image/png",
    }

    def guess_type(self, path):
        if os.path.basename(path) == "manifest.json":
            return "application/manifest+json; charset=utf-8"
        return super().guess_type(path)

    def end_headers(self):
        clean_path = self.path.split("?", 1)[0]
        if clean_path == "/sw.js":
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Service-Worker-Allowed", "/")
        super().end_headers()

    def translate_path(self, path):
        """Ensure static files are always served from BASE_DIR regardless of CWD."""
        rel = super().translate_path(path)
        rel_path = os.path.relpath(rel, os.getcwd())
        return os.path.join(BASE_DIR, rel_path)

    def do_GET(self):
        clean_path = self.path.split("?", 1)[0]

        if clean_path == "/healthz":
            self._send_json({"status": "ok"})
            return

        if clean_path == "/api/timings":
            self._send_json(load_data())
            return

        if clean_path.startswith("/api/timings/"):
            masjid_id = clean_path.split("/api/timings/", 1)[1].strip("/")
            data = load_data()
            if masjid_id in data:
                self._send_json(data[masjid_id])
            else:
                self._send_json({"error": "Masjid not found"}, 404)
            return

        if clean_path == "/api/info":
            self._send_json({"lan_ip": get_local_ip(), "port": PORT})
            return

        super().do_GET()

    def do_POST(self):
        clean_path = self.path.split("?", 1)[0]

        if clean_path.startswith("/api/timings/"):
            masjid_id = clean_path.split("/api/timings/", 1)[1].strip("/")
            if masjid_id not in DEFAULT_DATA:
                self._send_json({"error": "Masjid not found"}, 404)
                return

            try:
                content_length = int(self.headers.get("Content-Length", "0"))
                body = self.rfile.read(content_length)
                new_timings = json.loads(body.decode("utf-8"))
            except (ValueError, json.JSONDecodeError):
                self._send_json({"error": "Invalid JSON payload"}, 400)
                return

            with DATA_LOCK:
                if os.path.exists(DATA_FILE):
                    with open(DATA_FILE, "r", encoding="utf-8") as f:
                        data = json.load(f)
                else:
                    data = copy.deepcopy(DEFAULT_DATA)
                data[masjid_id] = new_timings
                _write_data_unlocked(data)

            self._send_json({"success": True, "message": "Timings saved and synced!"})
            return

        if clean_path.startswith("/api/reset/"):
            masjid_id = clean_path.split("/api/reset/", 1)[1].strip("/")
            if masjid_id not in DEFAULT_DATA:
                self._send_json({"error": "Masjid not found"}, 404)
                return

            with DATA_LOCK:
                if os.path.exists(DATA_FILE):
                    with open(DATA_FILE, "r", encoding="utf-8") as f:
                        data = json.load(f)
                else:
                    data = copy.deepcopy(DEFAULT_DATA)
                data[masjid_id] = copy.deepcopy(DEFAULT_DATA[masjid_id])
                _write_data_unlocked(data)

            self._send_json({"success": True, "message": "Reset to default timings!"})
            return

        self._send_json({"error": "Not found"}, 404)

    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def _send_json(self, payload, status=200):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format, *args):
        path = args[0].split()[1] if args and " " in args[0] else ""
        if "/api/" in path:
            print(f"[API] {args[0]}")


class ReusableThreadingHTTPServer(http.server.ThreadingHTTPServer):
    allow_reuse_address = True


if __name__ == "__main__":
    load_data()
    lan_ip = get_local_ip()
    server = ReusableThreadingHTTPServer(("0.0.0.0", PORT), NamazHandler)
    print("Masjid Namaz Clock Server running:", flush=True)
    print(f"  Listening on:  http://0.0.0.0:{PORT}", flush=True)
    print(f"  Local App:     http://localhost:{PORT}", flush=True)
    print(f"  Digital Board: http://localhost:{PORT}/board.html", flush=True)
    print(f"  LAN Board URL: http://{lan_ip}:{PORT}/board.html", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServer stopped.")
        server.server_close()
