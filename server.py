"""
Mauqeet Namaz Clock - Backend Server
=====================================
Serves the Mauqeet Namaz Clock PWA, Digital Board display,
prayer timing sync API, and background Web Push notifications.

Usage:
  python server.py

Endpoints:
  GET  /healthz                     -> Health check
  GET  /api/timings                 -> All masjids' timings
  GET  /api/timings/<masjid_id>     -> Timings for one masjid
  POST /api/timings/<masjid_id>     -> Save updated timings for one masjid
  POST /api/reset/<masjid_id>       -> Reset one masjid to default timings
  GET  /api/push/vapid-public-key   -> Public VAPID key for browser push subscribe
  POST /api/push/subscribe          -> Save/update device Web Push subscription
  POST /api/push/unsubscribe        -> Remove device Web Push subscription
"""

import copy
from datetime import datetime, timedelta, timezone
import http.server
import json
import os
import socket
import threading
import time

try:
    from zoneinfo import ZoneInfo
    IST_TZ = ZoneInfo("Asia/Kolkata")
except Exception:
    IST_TZ = timezone(timedelta(hours=5, minutes=30))

try:
    from pywebpush import WebPushException, webpush
except ImportError:
    webpush = None
    WebPushException = Exception

PORT = int(os.environ.get("PORT", "8080"))
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_FILE = os.environ.get("DATA_FILE", os.path.join(BASE_DIR, "data.json"))
SUBSCRIPTIONS_FILE = os.environ.get(
    "SUBSCRIPTIONS_FILE", os.path.join(BASE_DIR, "subscriptions.json")
)

# Built-in fallback EC P-256 VAPID keys (override via environment variables in production)
DEFAULT_VAPID_PUBLIC_KEY = (
    "BNSgKzZ5eTlLyKj4nR4ccS8ly0xqfXt29SIrcHKiq144lsWeFx8HOj6CCBnJJfgbbD0DkU_XO3To6PLiSAPvn0s"
)
DEFAULT_VAPID_PRIVATE_KEY = "4zOw7dpR1EPAZIhh91Jt0QbwpkzwenV_VEluH30Ukho"

VAPID_PUBLIC_KEY = os.environ.get("VAPID_PUBLIC_KEY") or DEFAULT_VAPID_PUBLIC_KEY
VAPID_PRIVATE_KEY = os.environ.get("VAPID_PRIVATE_KEY") or DEFAULT_VAPID_PRIVATE_KEY
VAPID_CLAIMS_SUB = os.environ.get("VAPID_CLAIMS_SUB", "mailto:admin@mauqeet.app")

DATA_LOCK = threading.Lock()
SUBS_LOCK = threading.Lock()
ALERTS_LOCK = threading.Lock()
SENT_ALERTS = set()

MASJID_DISPLAY_NAMES = {
    "masjid-e-bilal": "Masjid-e-Bilal",
    "masjid-e-quba": "Masjid-e-Quba",
    "masjid-e-amina": "Masjid-e-Amina",
    "masjid-e-madinah": "Masjid-e-Madinah",
    "masjid-e-sadiq-ul-ameen": "Masjid-e-Sadiq ul Ameen",
    "masjid-e-kaunain": "Masjid-e-Kaunain",
}

PRAYER_DISPLAY_NAMES = {
    "fajr": "Fajr",
    "zuhr": "Zuhr",
    "asr": "Asr",
    "maghrib": "Maghrib",
    "isha": "Isha",
}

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


def _write_json_atomic(file_path, payload):
    """Write JSON atomically to disk (caller holds the appropriate lock)."""
    parent_dir = os.path.dirname(file_path)
    if parent_dir:
        os.makedirs(parent_dir, exist_ok=True)
    tmp_path = file_path + ".tmp"
    with open(tmp_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2, ensure_ascii=False)
    os.replace(tmp_path, file_path)


def load_data():
    """Load prayer timings from data.json, creating defaults if missing."""
    with DATA_LOCK:
        if os.path.exists(DATA_FILE):
            try:
                with open(DATA_FILE, "r", encoding="utf-8") as f:
                    data = json.load(f)
                updated = False
                for key, val in DEFAULT_DATA.items():
                    if key not in data:
                        data[key] = copy.deepcopy(val)
                        updated = True
                if updated:
                    _write_json_atomic(DATA_FILE, data)
                return data
            except (json.JSONDecodeError, OSError):
                pass
        data = copy.deepcopy(DEFAULT_DATA)
        _write_json_atomic(DATA_FILE, data)
        return data


def save_data(data):
    """Thread-safe save of all timings to data.json."""
    with DATA_LOCK:
        _write_json_atomic(DATA_FILE, data)


def load_subscriptions():
    """Load saved Web Push subscriptions from subscriptions.json."""
    with SUBS_LOCK:
        if os.path.exists(SUBSCRIPTIONS_FILE):
            try:
                with open(SUBSCRIPTIONS_FILE, "r", encoding="utf-8") as f:
                    subs = json.load(f)
                if isinstance(subs, list):
                    return subs
            except (json.JSONDecodeError, OSError):
                pass
        return []


def upsert_subscription(subscription_info, masjid_id="all"):
    """Save or update a browser push subscription keyed by endpoint."""
    endpoint = subscription_info.get("endpoint")
    keys = subscription_info.get("keys")
    if not endpoint or not isinstance(keys, dict) or not keys.get("p256dh") or not keys.get("auth"):
        raise ValueError("Invalid push subscription: endpoint and keys.p256dh/auth required")

    target_masjid = masjid_id if masjid_id in DEFAULT_DATA else "all"
    record = {
        "endpoint": endpoint,
        "expirationTime": subscription_info.get("expirationTime"),
        "keys": {
            "p256dh": keys["p256dh"],
            "auth": keys["auth"],
        },
        "masjid_id": target_masjid,
        "updated_at": datetime.now(IST_TZ).isoformat(),
    }

    with SUBS_LOCK:
        subs = []
        if os.path.exists(SUBSCRIPTIONS_FILE):
            try:
                with open(SUBSCRIPTIONS_FILE, "r", encoding="utf-8") as f:
                    loaded = json.load(f)
                if isinstance(loaded, list):
                    subs = loaded
            except (json.JSONDecodeError, OSError):
                subs = []

        subs = [s for s in subs if s.get("endpoint") != endpoint]
        subs.append(record)
        _write_json_atomic(SUBSCRIPTIONS_FILE, subs)
        return len(subs), target_masjid


def remove_subscriptions(endpoints):
    """Delete expired or unsubscribed endpoints from subscriptions.json."""
    if not endpoints:
        return
    remove_set = set(endpoints)
    with SUBS_LOCK:
        if not os.path.exists(SUBSCRIPTIONS_FILE):
            return
        try:
            with open(SUBSCRIPTIONS_FILE, "r", encoding="utf-8") as f:
                subs = json.load(f)
        except (json.JSONDecodeError, OSError):
            return
        filtered = [s for s in subs if s.get("endpoint") not in remove_set]
        if len(filtered) != len(subs):
            _write_json_atomic(SUBSCRIPTIONS_FILE, filtered)


def format_time_12(time24):
    """Convert HH:MM (24h) string to 12-hour format for notification text."""
    try:
        hour_str, min_str = time24.split(":")
        hour = int(hour_str)
        minute = int(min_str)
    except (ValueError, AttributeError):
        return time24
    ampm = "PM" if hour >= 12 else "AM"
    hour12 = hour % 12 or 12
    return f"{hour12}:{minute:02d} {ampm}"


def send_push_notification(sub_record, payload):
    """Send a single Web Push notification; returns 'ok', 'expired', or 'error'."""
    if webpush is None:
        return "error"

    subscription_info = {
        "endpoint": sub_record["endpoint"],
        "keys": sub_record["keys"],
    }
    try:
        webpush(
            subscription_info=subscription_info,
            data=json.dumps(payload),
            vapid_private_key=VAPID_PRIVATE_KEY,
            vapid_claims={"sub": VAPID_CLAIMS_SUB},
            ttl=300,
        )
        return "ok"
    except WebPushException as exc:
        status = getattr(getattr(exc, "response", None), "status_code", None)
        if status in (404, 410):
            return "expired"
        print(f"[PUSH] Delivery failed (status={status}): {exc}", flush=True)
        return "error"
    except Exception as exc:
        print(f"[PUSH] Unexpected error: {exc}", flush=True)
        return "error"


def check_and_dispatch_pushes(now_ist=None):
    """
    Check all masjids' Azaan and Jamaath timings against IST + 5 minutes.
    Returns count of notifications sent during this tick.
    """
    if now_ist is None:
        now_ist = datetime.now(IST_TZ)

    target_dt = now_ist + timedelta(minutes=5)
    target_hm = target_dt.strftime("%H:%M")
    today_str = now_ist.strftime("%Y-%m-%d")

    data = load_data()
    subs = load_subscriptions()
    if not subs:
        return 0

    sent_count = 0
    expired_endpoints = []

    with ALERTS_LOCK:
        # Prune alerts from earlier days
        stale_keys = [k for k in SENT_ALERTS if k[0] != today_str]
        for k in stale_keys:
            SENT_ALERTS.discard(k)

        for masjid_id, masjid_timings in data.items():
            masjid_name = MASJID_DISPLAY_NAMES.get(masjid_id, masjid_id)
            for prayer_id, prayer_label in PRAYER_DISPLAY_NAMES.items():
                prayer_obj = masjid_timings.get(prayer_id)
                if not isinstance(prayer_obj, dict):
                    continue

                events = (
                    ("azaan", "Azaan", prayer_obj.get("azaan")),
                    ("prayer", "Jamaath", prayer_obj.get("prayer")),
                )
                for event_key, event_label, time_24 in events:
                    if time_24 != target_hm:
                        continue

                    dedup_key = (today_str, masjid_id, prayer_id, event_key)
                    if dedup_key in SENT_ALERTS:
                        continue

                    matching_subs = [
                        s for s in subs if s.get("masjid_id") in ("all", masjid_id)
                    ]
                    if not matching_subs:
                        SENT_ALERTS.add(dedup_key)
                        continue

                    payload = {
                        "title": f"{prayer_label} {event_label} in 5 Minutes",
                        "body": f"{masjid_name} • {event_label} at {format_time_12(time_24)}",
                        "icon": "/icon-192.png",
                        "badge": "/icon-192.png",
                        "tag": f"{today_str}-{masjid_id}-{prayer_id}-{event_key}",
                        "url": f"/?masjid={masjid_id}",
                    }

                    for sub in matching_subs:
                        outcome = send_push_notification(sub, payload)
                        if outcome == "ok":
                            sent_count += 1
                        elif outcome == "expired":
                            expired_endpoints.append(sub["endpoint"])

                    SENT_ALERTS.add(dedup_key)

    if expired_endpoints:
        remove_subscriptions(expired_endpoints)

    return sent_count


def push_scheduler_loop(stop_event):
    """Background daemon loop checking prayer timings every 30 seconds in IST."""
    print("[PUSH] Scheduler started (Asia/Kolkata, 30s interval)", flush=True)
    if webpush is None:
        print("[PUSH] WARNING: pywebpush is not installed; push delivery disabled.", flush=True)
    while not stop_event.is_set():
        try:
            check_and_dispatch_pushes()
        except Exception as exc:
            print(f"[PUSH] Scheduler tick error: {exc}", flush=True)
        stop_event.wait(30)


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
    """HTTP handler serving static files, PWA assets, timing sync, and Web Push API."""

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

    def _read_json_body(self):
        content_length = int(self.headers.get("Content-Length", "0"))
        body = self.rfile.read(content_length)
        return json.loads(body.decode("utf-8"))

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

        if clean_path == "/api/push/vapid-public-key":
            self._send_json({"publicKey": VAPID_PUBLIC_KEY})
            return

        if clean_path == "/api/info":
            self._send_json({"lan_ip": get_local_ip(), "port": PORT})
            return

        super().do_GET()

    def do_POST(self):
        clean_path = self.path.split("?", 1)[0]

        if clean_path == "/api/push/subscribe":
            try:
                body = self._read_json_body()
                sub = body.get("subscription") if isinstance(body, dict) and "subscription" in body else body
                masjid_id = body.get("masjid_id", "all") if isinstance(body, dict) else "all"
                total, target_masjid = upsert_subscription(sub, masjid_id)
                self._send_json({
                    "success": True,
                    "masjid_id": target_masjid,
                    "totalSubscriptions": total,
                    "message": "Subscribed to background prayer alerts!",
                })
            except (ValueError, KeyError, TypeError, json.JSONDecodeError) as exc:
                self._send_json({"error": str(exc)}, 400)
            return

        if clean_path == "/api/push/unsubscribe":
            try:
                body = self._read_json_body()
                endpoint = body.get("endpoint")
                if endpoint:
                    remove_subscriptions([endpoint])
                self._send_json({"success": True})
            except (ValueError, json.JSONDecodeError):
                self._send_json({"error": "Invalid JSON payload"}, 400)
            return

        if clean_path.startswith("/api/timings/"):
            masjid_id = clean_path.split("/api/timings/", 1)[1].strip("/")
            if masjid_id not in DEFAULT_DATA:
                self._send_json({"error": "Masjid not found"}, 404)
                return

            try:
                new_timings = self._read_json_body()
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
                _write_json_atomic(DATA_FILE, data)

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
                _write_json_atomic(DATA_FILE, data)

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
            print(f"[API] {args[0]}", flush=True)


class ReusableThreadingHTTPServer(http.server.ThreadingHTTPServer):
    allow_reuse_address = True


if __name__ == "__main__":
    load_data()
    stop_event = threading.Event()
    scheduler_thread = threading.Thread(
        target=push_scheduler_loop,
        args=(stop_event,),
        daemon=True,
        name="PushScheduler",
    )
    scheduler_thread.start()

    lan_ip = get_local_ip()
    server = ReusableThreadingHTTPServer(("0.0.0.0", PORT), NamazHandler)
    print("Mauqeet Namaz Clock Server running:", flush=True)
    print(f"  Listening on:  http://0.0.0.0:{PORT}", flush=True)
    print(f"  Local App:     http://localhost:{PORT}", flush=True)
    print(f"  Digital Board: http://localhost:{PORT}/board.html", flush=True)
    print(f"  LAN Board URL: http://{lan_ip}:{PORT}/board.html", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServer stopped.")
        stop_event.set()
        server.server_close()
