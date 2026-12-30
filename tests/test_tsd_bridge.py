import unittest
import asyncio
import json
from unittest.mock import AsyncMock, patch

from aiohttp.test_utils import AioHTTPTestCase
from tools import tsd_bridge as bridge


class Commands(unittest.TestCase):
    def test_scan(self):
        args = bridge.command(dict(op="scan", code="00001234"), None)
        self.assertEqual(args[-1], "00001234")
        self.assertIn(bridge.PACKAGE, args)
        for code in ("", "a;b", "a b", "x"*129, 123):
            with self.assertRaises(ValueError):
                bridge.command(dict(op="scan", code=code), None)

    def test_input(self):
        self.assertEqual(bridge.command(dict(op="tap", x=1, y=0), (540,960)),
                         ["input","tap","539","0"])
        for cmd in [dict(op="tap", x=-1, y=0), dict(op="shell"), dict(op="swipe")]:
            with self.assertRaises(ValueError):
                bridge.command(cmd, (540,960))

    def test_wrong_device(self):
        with patch.object(bridge, "adb", AsyncMock(return_value=b"other")):
            with self.assertRaises(RuntimeError):
                asyncio.run(bridge.check_device())


class TestSync(unittest.IsolatedAsyncioTestCase):
    async def test_test_only_and_shared_poll(self):
        source = bridge.TestReports()
        source.api.seconds = 10
        with patch.object(source.api, "handle", side_effect=[
            (200, {"cells": []}), (502, {"error": "offline"}), (200, {"cells": [1]})
        ]) as handle:
            first, second = await asyncio.gather(source.read(), source.read())
            self.assertEqual(first[0], second[0])
            handle.assert_called_once_with("report", {}, True)
            source.next_poll = 0
            self.assertEqual(json.loads((await source.read())[0]), {"tsdSyncError": "offline"})
            source.next_poll = 0
            self.assertEqual(json.loads((await source.read())[0]), {"cells": [1]})
            self.assertTrue(all(c.args == ("report", {}, True) for c in handle.call_args_list))


class Access(AioHTTPTestCase):
    async def get_application(self):
        return bridge.create_app()

    async def test_origin(self):
        headers = {"Host":"127.0.0.1:8765"}
        page = await self.client.get("/test", headers=headers)
        self.assertIn("/js/tsd.js", await page.text())
        for origin in (None, "https://example.org"):
            if origin:
                headers["Origin"] = origin
            response = await self.client.get("/test/terminal", headers=headers)
            self.assertEqual(response.status, 403)

    async def test_report_socket(self):
        headers = {"Host":"127.0.0.1:8765", "Origin":bridge.ORIGIN}
        api = self.app[bridge.REPORTS].api
        with patch.object(bridge, "DIRECT", True), patch.object(
            api, "handle", return_value=(200, {"cells": []})
        ) as handle:
            async with self.client.ws_connect("/test/ws/report", headers=headers) as ws:
                self.assertEqual(await ws.receive_json(timeout=2), {"cells":[]})
                handle.assert_called_once_with("report", {}, True)
