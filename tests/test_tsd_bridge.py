import unittest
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
        import asyncio
        with patch.object(bridge, "adb", AsyncMock(return_value=b"other")):
            with self.assertRaises(RuntimeError):
                asyncio.run(bridge.check_device())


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
