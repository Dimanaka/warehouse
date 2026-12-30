"""Loopback-only test workstation for the dedicated SAT Android emulator."""
import asyncio
import json
import os
import re
import struct
import sys
from pathlib import Path

from aiohttp import ClientSession, WSMsgType, web

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "server"))
from disna_api import WarehouseAPI, load_env_file

load_env_file(ROOT / ".env")
SDK = Path(os.getenv("ANDROID_HOME") or Path(os.environ.get("LOCALAPPDATA", "")) / "Android/Sdk")
ADB = SDK / "platform-tools" / "adb.exe"
SERIAL = "emulator-5580"
ORIGIN = "http://127.0.0.1:8765"
PACKAGE = "ua.sat.tsd.warehouse"
BUSY = web.AppKey("busy", asyncio.Lock)
DIRECT = bool(os.getenv("DB_TEST_URL", "").strip())
UPSTREAM = os.getenv("TSD_WAREHOUSE_ORIGIN", "").rstrip("/")


async def adb(*args, timeout=8):
    proc = await asyncio.create_subprocess_exec(
        str(ADB), "-s", SERIAL, *args, stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE, creationflags=0x08000000 if os.name == "nt" else 0)
    try:
        out, _ = await asyncio.wait_for(proc.communicate(), timeout)
    finally:
        if proc.returncode is None:
            proc.kill()
            await proc.wait()
    if proc.returncode:
        raise RuntimeError("Немає зв’язку з Android. Перезапустіть WarehouseTSD.")
    return out


async def check_device():
    name = (await adb("emu", "avd", "name")).splitlines()
    if not name or name[0].strip() != b"WarehouseTSD":
        raise RuntimeError("Очікується емулятор WarehouseTSD.")


def command(data, size):
    if not isinstance(data, dict):
        raise ValueError
    kind = data.get("op")
    if kind == "scan":
        code = data.get("code")
        if not isinstance(code, str) or not re.fullmatch(r"[A-Za-z0-9._:/+\-]{1,128}", code):
            raise ValueError
        return ["am", "broadcast", "-a", "device.scanner.EVENT", "-p", PACKAGE,
                "--es", "EXTRA_EVENT_DECODE_STRING_VALUE", code]
    if kind == "start":
        return ["am", "start", "-n", PACKAGE + "/ua.sat.tsd.Main"]
    if kind in ("back", "enter", "delete"):
        return ["input", "keyevent", {"back":"4", "enter":"66", "delete":"67"}[kind]]
    if kind not in ("tap", "swipe") or not size:
        raise ValueError
    args = ["input", kind]
    for key, limit in zip(("x", "y", "x2", "y2"), size * (2 if kind == "swipe" else 1)):
        v = data.get(key)
        if type(v) not in (float, int) or not 0 <= v <= 1:
            raise ValueError
        args.append(str(round(v * (limit-1))))
    if kind == "swipe":
        args.append("300")
    return args


@web.middleware
async def local_only(request, handler):
    if request.host != "127.0.0.1:8765" or request.remote != "127.0.0.1":
        raise web.HTTPForbidden()
    if request.headers.get("Origin", ORIGIN) != ORIGIN:
        raise web.HTTPForbidden()
    response = await handler(request)
    if not response.prepared:
        response.headers.update({"X-Frame-Options": "DENY", "Cache-Control": "no-store",
                                 "X-Content-Type-Options": "nosniff"})
    return response


async def terminal(request):
    if request.headers.get("Origin") != ORIGIN:
        raise web.HTTPForbidden()
    if request.app[BUSY].locked():
        raise web.HTTPConflict()
    async with request.app[BUSY]:
        ws = web.WebSocketResponse(max_msg_size=1024, heartbeat=20)
        await ws.prepare(request)
        size = None
        try:
            await check_device()
            await adb("shell", "input", "keyevent", "KEYCODE_WAKEUP")
            await adb("shell", "wm", "dismiss-keyguard")
            async for msg in ws:
                if msg.type != WSMsgType.TEXT:
                    break
                try:
                    data = json.loads(msg.data)
                    if data == {"op":"frame"}:
                        png = await adb("exec-out", "screencap", "-p")
                        if not png.startswith(b"\x89PNG\r\n\x1a\n") or len(png) < 24:
                            raise RuntimeError("Не вдалося отримати екран емулятора.")
                        size = struct.unpack(">II", png[16:24])
                        await ws.send_bytes(png)
                    else:
                        args = command(data, size)
                        await adb("shell", *args)
                        await ws.send_json({"ok":data["op"]})
                except ValueError:
                    await ws.send_json({"error":"Непідтримана команда або формат штрихкоду."})
        except (RuntimeError, OSError) as error:
            if not ws.closed:
                await ws.send_json({"error":str(error) if isinstance(error, RuntimeError)
                                    else "Перевірте Android SDK і зв’язок з емулятором."})
        finally:
            await ws.close()
        return ws


class TestReports:
    """Share a single read-only request across local tabs."""
    def __init__(self):
        self.api = WarehouseAPI()
        self.lock = asyncio.Lock()
        self.latest = None
        self.next_poll = 0

    async def read(self):
        async with self.lock:
            clock = asyncio.get_running_loop().time
            if self.latest is None or clock() >= self.next_poll:
                try:
                    status, result = await asyncio.to_thread(self.api.handle, "report", {}, True)
                    if status != 200:
                        result = {"tsdSyncError": result["error"]}
                except Exception:
                    result = {"tsdSyncError": "Помилка отримання тестового звіту."}
                self.latest = json.dumps(result, ensure_ascii=False, separators=(",", ":"))
                self.next_poll = clock() + self.api.seconds
            return self.latest, max(0, self.next_poll - clock())


REPORTS = web.AppKey("test_reports", TestReports)


async def stream_reports(ws, source):
    previous = None
    while not ws.closed:
        payload, delay = await source.read()
        if payload != previous:
            await ws.send_str(payload)
            previous = payload
        if not source.api.seconds:
            return
        await asyncio.sleep(delay)


async def reports(request):
    if request.headers.get("Origin") != ORIGIN:
        raise web.HTTPForbidden()
    if not DIRECT:
        return await relay_reports(request)
    ws = web.WebSocketResponse(heartbeat=20, max_msg_size=1024)
    await ws.prepare(request)
    task = asyncio.create_task(stream_reports(ws, request.app[REPORTS]))
    try:
        async for _ in ws:
            break
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
    return ws


async def relay_reports(request):
    if not UPSTREAM or request.headers.get("Origin") != ORIGIN:
        raise web.HTTPForbidden()
    # Only the test channel is forwarded. No route to the production report or API.
    ws = web.WebSocketResponse(heartbeat=20)
    await ws.prepare(request)
    async with ClientSession() as client:
        async with client.ws_connect(UPSTREAM + "/test/ws/report", origin=UPSTREAM,
                                     max_msg_size=128*1024*1024) as source:
            async def relay():
                async for msg in source:
                    if msg.type == WSMsgType.TEXT:
                        await ws.send_str(msg.data)
                await ws.close()
            task = asyncio.create_task(relay())
            try:
                async for _ in ws:
                    break
            finally:
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)
    return ws


async def asset(request):
    name = request.match_info["name"]
    if name == "test":
        html = (ROOT / "web/warehouse.html").read_text(encoding="utf-8")
        return web.Response(text=html.replace("</body>", '<script src="/js/tsd.js"></script></body>'),
                            headers={"Content-Security-Policy": "script-src 'self' 'unsafe-inline'; frame-ancestors 'none'"},
                            content_type="text/html")
    if name in ("warehouse-config.js", "passport-images.js"):
        return web.Response(text="window.livePassports=" + json.dumps(DIRECT or bool(UPSTREAM)) + ";",
                            content_type="application/javascript")
    if name == "data/cameras.txt":
        return web.Response(text="")
    if re.fullmatch(r"(?:js|vendor)/[\w.-]+\.js", name):
        return web.FileResponse(ROOT / "web" / name)
    if re.fullmatch(r"docs/(?:user-guide\.html|screens/[\w-]+\.png)", name):
        return web.FileResponse(ROOT / name)
    raise web.HTTPNotFound()


def create_app():
    app = web.Application(middlewares=[local_only])
    app[BUSY] = asyncio.Lock()
    app[REPORTS] = TestReports()
    app.router.add_get("/test/terminal", terminal)
    app.router.add_get("/test/ws/report", reports)
    app.router.add_get("/{name:.*}", asset)
    return app


if __name__ == "__main__":
    if not DIRECT and UPSTREAM and not re.fullmatch(r"https?://[\w.-]+(?::\d+)?", UPSTREAM):
        raise SystemExit("TSD_WAREHOUSE_ORIGIN must be the warehouse origin without a path.")
    print(ORIGIN + "/test", flush=True)
    web.run_app(create_app(), host="127.0.0.1", port=8765, access_log=None)
