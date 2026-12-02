"""Kasboek op deze computer, bereikbaar voor je telefoon op hetzelfde wifi-netwerk."""

import json
import os
import socket
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "kasboek-data.json"
PORT = 8765
MAX_BODY = 2_000_000

os.chdir(ROOT)


def default_ip():
    try:
        probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        probe.connect(("8.8.8.8", 80))
        ip = probe.getsockname()[0]
        probe.close()
        if ip and ip != "127.0.0.1":
            return ip
    except OSError:
        pass
    return ""


def phone_urls():
    ip = default_ip()
    return [f"http://{ip}:{PORT}"] if ip else []


def valid_book(data):
    return (
        isinstance(data, dict)
        and data.get("version") == 1
        and isinstance(data.get("incomes"), list)
        and isinstance(data.get("fixed"), list)
        and isinstance(data.get("expenses"), list)
    )


class KasboekHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path == "/api/info":
            urls = phone_urls()
            self.send_json({"urls": urls, "port": PORT})
            return
        if path == "/api/kasboek":
            if not DATA.exists():
                self.send_json(None)
                return
            try:
                payload = json.loads(DATA.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                self.send_error(500, "Kasboek-bestand is niet leesbaar")
                return
            self.send_json(payload)
            return
        super().do_GET()

    def do_PUT(self):
        if self.path.split("?", 1)[0] != "/api/kasboek":
            self.send_error(404)
            return
        length = int(self.headers.get("Content-Length", "0") or 0)
        if length <= 0 or length > MAX_BODY:
            self.send_error(400, "Ongeldig kasboek")
            return
        try:
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self.send_error(400, "Ongeldig kasboek")
            return
        if not valid_book(payload):
            self.send_error(400, "Ongeldig kasboek")
            return
        temporary = DATA.with_suffix(".json.tmp")
        temporary.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        temporary.replace(DATA)
        self.send_response(204)
        self.end_headers()

    def send_json(self, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, fmt, *args):
        message = fmt % args
        if "/api/" in message or " 4" in message or " 5" in message:
            super().log_message(fmt, *args)


def main():
    try:
        server = ThreadingHTTPServer(("0.0.0.0", PORT), KasboekHandler)
    except OSError as error:
        print(f"Poort {PORT} is al in gebruik. Kasboek draait misschien al. ({error})")
        raise SystemExit(1) from error
    urls = [f"http://127.0.0.1:{PORT}"] + phone_urls()
    print("Kasboek draait. Laat dit venster open.", flush=True)
    print("Op deze computer:", urls[0], flush=True)
    if len(urls) > 1:
        print("Op je telefoon, zelfde wifi:", urls[1], flush=True)
    else:
        print("Geen wifi-adres gevonden. Je telefoon kan Kasboek dan niet openen.", flush=True)
    print("Sluit dit venster om te stoppen.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nKasboek gestopt.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
