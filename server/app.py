"""Запуск складу: python server/app.py. Оновити автономну версію: python tools/extract_product_photos.py."""
import argparse
import asyncio
import json
import hashlib
import logging
import re
import os
from pathlib import Path
from ipaddress import ip_address, ip_network
from contextlib import asynccontextmanager

import uvicorn
from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse, Response
from starlette.concurrency import run_in_threadpool

try:
    from .disna_api import WarehouseAPI
except ImportError:
    from disna_api import WarehouseAPI

ROOT = Path(__file__).resolve().parent.parent
TYPES = {".png": "png", ".jpg": "jpeg", ".jpeg": "jpeg", ".webp": "webp",
         ".gif": "gif", ".avif": "avif", ".bmp": "bmp"}

PASSPORTS = ROOT / "passports"
HOME = "web/warehouse.html"
ASSET_FILES = {
    "docs/user-guide.html": ROOT / "docs/user-guide.html",
    **{f"docs/screens/{image.name}": image for image in (ROOT / "docs/screens").glob("*.png")},
    "js/camera-streams.js": ROOT / "web/js/camera-streams.js",
    "js/packing-layer.js": ROOT / "web/js/packing-layer.js",
    "js/persons-layer.js": ROOT / "web/js/persons-layer.js",
    "js/person-actions.js": ROOT / "web/js/person-actions.js",
    "js/ramps-layer.js": ROOT / "web/js/ramps-layer.js",
    "js/ready-layer.js": ROOT / "web/js/ready-layer.js",
    "js/receiving-layer.js": ROOT / "web/js/receiving-layer.js",
    "js/report-data.js": ROOT / "web/js/report-data.js",
    "js/report-worker.js": ROOT / "web/js/report-worker.js",
    "js/works-worker.js": ROOT / "web/js/works-worker.js",
    "js/works-panel.js": ROOT / "web/js/works-panel.js",
    "js/sync-client.js": ROOT / "web/js/sync-client.js",
    "vendor/three.min.js": ROOT / "web/vendor/three.min.js",
    "vendor/qrcode.js": ROOT / "web/vendor/qrcode.js",
    "data/cameras.txt": ROOT / "web/data/cameras.txt",
}


def load_env_file(path):
    try:
        lines = path.read_text(encoding="utf-8-sig").splitlines()
    except OSError:
        return
    for line in lines:
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip()
        if key.startswith("export "):
            key = key[7:].strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in {"'", '"'}:
            value = value[1:-1]
        elif " #" in value:
            value = value.split(" #", 1)[0].rstrip()
        if key and key not in os.environ:
            os.environ[key] = value


load_env_file(ROOT / ".env")


def find_photo(barcode, directory=PASSPORTS):
    if not re.fullmatch(r"[0-9]{1,64}", barcode):
        return None
    folder = directory / barcode
    if not folder.is_dir():
        return None
    names = ("image_2.", "image_1.")
    try:
        for name in names:
            for path in sorted(folder.iterdir()):
                if path.name.startswith(name) and path.suffix.lower() in TYPES and path.is_file() and path.stat().st_size:
                    return path
        for path in sorted(folder.iterdir()):
            if path.suffix.lower() in TYPES and path.is_file() and path.stat().st_size:
                return path
    except OSError as exc:
        logging.warning("Не вдалося прочитати фото товару %s: %s", barcode, exc)
    return None


NO_STORE = {"Cache-Control": "no-store"}
MIME = {".html": "text/html", ".js": "text/javascript", ".txt": "text/plain", ".png": "image/png"}


class ReportChannel:
    def __init__(self, test_mode: bool):
        self.test_mode = test_mode
        self.connections = set()
        self.latest_report = None
        self.latest_signature = None
        self.wakeup = asyncio.Event()


@asynccontextmanager
async def lifespan(app: FastAPI):
    PASSPORTS.mkdir(exist_ok=True)
    app.state.api = WarehouseAPI()
    app.state.channels = {
        False: ReportChannel(False),
        True: ReportChannel(True),
    }
    update_task = asyncio.create_task(update_report_loop(app, app.state.channels[False]))
    test_update_task = asyncio.create_task(update_report_loop(app, app.state.channels[True]))
    app.state.update_task = update_task
    app.state.test_update_task = test_update_task
    app.state.networks = trusted_networks()
    if not app.state.api.settings()["configured"]:
        logging.warning("Доступ до API не налаштовано. Задайте DB_LOGIN і DB_PASSWORD у env-файлі.")
    yield
    update_task.cancel()
    test_update_task.cancel()
    for task in (update_task, test_update_task):
        try:
            await task
        except asyncio.CancelledError:
            pass


app = FastAPI(title="Warehouse 3D", lifespan=lifespan, openapi_url=None)


async def broadcast_report(channel: ReportChannel, result):
    serialized = json.dumps(result, ensure_ascii=False, separators=(",", ":"))
    signature = hashlib.sha256(serialized.encode("utf-8")).hexdigest()
    if channel.latest_signature == signature:
        return
    channel.latest_signature = signature
    channel.latest_report = result
    stale = []
    for connection in tuple(channel.connections):
        try:
            await connection.send_json(result)
        except (RuntimeError, WebSocketDisconnect):
            stale.append(connection)
    for connection in stale:
        channel.connections.discard(connection)


async def update_report_loop(app: FastAPI, channel: ReportChannel):
    api = app.state.api
    if not api.settings()["configured"]:
        return
    while True:
        if channel.test_mode and not channel.connections:
            channel.wakeup.clear()
            await channel.wakeup.wait()
            continue
        try:
            status, result = await run_in_threadpool(api.handle, "report", {}, channel.test_mode)
            if status == 200:
                await broadcast_report(channel, result)
            else:
                logging.error("Не вдалося оновити звіт%s: %s",
                              " (тест)" if channel.test_mode else "",
                              result.get("error", "невідома помилка"))
        except Exception as exc:
            logging.exception("Помилка оновлення звіту%s: %s",
                              " (тест)" if channel.test_mode else "", exc)
        if api.seconds <= 0:
            return
        if channel.test_mode:
            channel.wakeup.clear()
            try:
                await asyncio.wait_for(channel.wakeup.wait(), timeout=api.seconds)
            except asyncio.TimeoutError:
                pass
        else:
            await asyncio.sleep(api.seconds)


LOCAL_NETWORK_DEFAULTS = "10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,fc00::/7"


def parse_networks(env_name, default=LOCAL_NETWORK_DEFAULTS):
    raw = os.getenv(env_name) or default
    return tuple(ip_network(value.strip(), strict=False) for value in raw.split(",") if value.strip())


def trusted_networks():
    return parse_networks("WAREHOUSE_NETWORKS")


def allowed_client(client, networks):
    if not client:
        return False
    try:
        address = ip_address(client)
    except ValueError:
        return False
    address = getattr(address, "ipv4_mapped", None) or address
    return address.is_loopback or any(address in network for network in networks)


@app.middleware("http")
async def network_access(request: Request, call_next):
    client = request.client.host if request.client else None
    if not allowed_client(client, request.app.state.networks):
        logging.warning("403: клієнт %s поза дозволеною мережою.", client)
        return Response(status_code=403)
    host = request.headers.get("host", "").lower()
    origin = request.headers.get("origin")
    if ((origin or request.method == "POST") and origin != f"{request.scope['scheme']}://{host}"):
        logging.warning("403: недозволений Origin %s для Host %s.", origin, host)
        return JSONResponse({"error": "Запит заборонено."}, status_code=403)
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "SAMEORIGIN"
    response.headers["Cross-Origin-Resource-Policy"] = "same-origin"
    return response


def api_response(api, action, data, test_mode=False):
    # Синхронні запити до сервера звітів та серіалізація великих відповідей.
    status, result = api.handle(action, data, test_mode)
    if action == "works" and isinstance(result, bytes):
        return Response(result, status_code=status, media_type="application/json", headers=NO_STORE)
    return JSONResponse(result, status_code=status, headers=NO_STORE)


@app.post("/api/settings")
@app.post("/api/employee")
@app.post("/api/history")
@app.post("/api/works")
@app.post("/test/api/works")
@app.post("/test/api/history")
@app.post("/api/ramp")
@app.post("/api/report")
@app.post("/test/api/settings")
@app.post("/test/api/employee")
@app.post("/test/api/ramp")
@app.post("/test/api/report")
async def warehouse_request(request: Request):
    headers = request.headers
    if headers.get("content-type", "").split(";")[0].strip().lower() != "application/json":
        return JSONResponse({"error": "Запит заборонено."}, 403, headers=NO_STORE)
    try:
        size = int(headers.get("content-length", 0))
        if not 0 < size <= 16384:
            raise ValueError
        data = await request.json()
        if not isinstance(data, dict):
            raise ValueError
    except (ValueError, RecursionError):
        return JSONResponse({"error": "Некоректний запит JSON."}, 400, headers=NO_STORE)
    test_mode = request.url.path.startswith("/test/")
    action = request.url.path.rsplit("/", 1)[-1]
    return await run_in_threadpool(api_response, request.app.state.api, action, data, test_mode)


@app.get("/passport-images.js")
async def live_passports():
    return Response("window.livePassports = true;", media_type="text/javascript", headers=NO_STORE)


@app.get("/warehouse-config.js")
async def browser_config():
    try:
        reconnect_seconds = max(0, int(os.getenv("WAREHOUSE_WEBSOCKET_RECONNECT_SECONDS", "3")))
    except ValueError:
        reconnect_seconds = 3
    camera_url = os.getenv("WAREHOUSE_CAMERA_URL", "").strip()
    local_camera_url = os.getenv("WAREHOUSE_CAMERA_LOCAL_URL", "").strip()
    script = (
        "window.warehouseConfig = "
        + json.dumps({
            "reconnectSeconds": reconnect_seconds,
            "cameraUrl": camera_url,
            "cameraLocalUrl": local_camera_url,
        })
        + ";"
    )
    return Response(script, media_type="text/javascript", headers=NO_STORE)


async def _report_socket(websocket: WebSocket, test_mode: bool):
    await websocket.accept()
    channel = websocket.app.state.channels[test_mode]
    channel.connections.add(websocket)
    if test_mode and len(channel.connections) == 1:
        channel.wakeup.set()
    try:
        if channel.latest_report is not None:
            await websocket.send_json(channel.latest_report)
        while True:
            await websocket.receive_text()
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        channel.connections.discard(websocket)


@app.websocket("/ws/report")
async def report_socket(websocket: WebSocket):
    await _report_socket(websocket, False)


@app.websocket("/test/ws/report")
async def test_report_socket(websocket: WebSocket):
    await _report_socket(websocket, True)


@app.get("/photo/{barcode}")
def photo(barcode: str):
    path = find_photo(barcode)
    if not path:
        return Response(status_code=204, headers=NO_STORE)
    kind = TYPES.get(path.suffix.lower(), "png")
    try:
        cache_seconds = max(0, int(os.getenv("PHOTO_CACHE_SECONDS", "604800")))
    except ValueError:
        cache_seconds = 604800
    headers = {"Cache-Control": f"public, max-age={cache_seconds}, immutable"}
    return FileResponse(path, media_type="image/" + kind, headers=headers)


@app.get("/")
@app.get("/test")
async def home():
    return FileResponse(ROOT / HOME, media_type=MIME[".html"], headers=NO_STORE)


@app.get("/{path:path}")
def asset(path: str):
    file_path = ASSET_FILES.get(path)
    if file_path is None or not file_path.is_file():
        return Response(status_code=404)
    return FileResponse(file_path, media_type=MIME[file_path.suffix], headers=NO_STORE)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--prepare", action="store_true", help="Оновити фото для HTML без сервера")
    parser.add_argument("--host", default=os.getenv("WAREHOUSE_HOST", "0.0.0.0"))
    try:
        default_port = int(os.getenv("WAREHOUSE_PORT", "9090"))
    except ValueError:
        default_port = 9090
    parser.add_argument("--port", type=int, default=default_port)
    args = parser.parse_args()
    PASSPORTS.mkdir(exist_ok=True)
    if args.prepare:
        count = sum(1 for folder in PASSPORTS.iterdir()
                    if folder.is_dir() and find_photo(folder.name, PASSPORTS) is not None)
        print("Штрихкодів із фото:", count)
        return

    uvicorn.run(app, host=args.host, port=args.port, proxy_headers=False, access_log=False)


if __name__ == "__main__":
    main()
