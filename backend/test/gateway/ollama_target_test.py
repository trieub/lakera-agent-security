"""Tests for gateway/ollama_target.py: which addresses are accepted, and which calls they apply to. Standard library
only, with small stand-ins for the other modules; `litellm_check.py` runs the same file inside LiteLLM.
Started by `backend/test/ollama-target.test.js`; to run alone: `python3 backend/test/gateway/ollama_target_test.py`."""

import asyncio
import json
import os
import sys
import types
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
DEFAULT = "http://host.docker.internal:11434"


class HTTPException(Exception):
    def __init__(self, status_code, detail=None):
        super().__init__(str(detail))
        self.status_code, self.detail = status_code, detail


class APIRouter:
    def __init__(self, **_):
        self.routes = []

    def get(self, path):
        return lambda function: self.routes.append(path) or function

    post = put = delete = get


class Table:
    """The one table of LiteLLM's database that is used."""

    def __init__(self):
        self.rows, self.fail = {}, False

    async def find_unique(self, where):
        if self.fail:
            raise ConnectionError("postgres:5432 refused")
        value = self.rows.get(where["param_name"])
        return types.SimpleNamespace(param_value=value) if value else None

    async def upsert(self, where, data):
        self.rows[where["param_name"]] = data["update"]["param_value"]

    async def delete_many(self, where):
        self.rows.pop(where["param_name"], None)


app = types.SimpleNamespace(router=types.SimpleNamespace(routes=["litellm"]))
table = Table()
client = types.SimpleNamespace(db=types.SimpleNamespace(litellm_config=table))
proxy = types.ModuleType("litellm.proxy.proxy_server")
proxy.app, proxy.prisma_client = app, client
for name, members in {
    "fastapi": {"HTTPException": HTTPException, "APIRouter": APIRouter, "Request": object},
    "httpx": {},
    "litellm": {},
    "litellm.integrations": {},
    "litellm.integrations.custom_logger": {"CustomLogger": object},
    "litellm.proxy": {"proxy_server": proxy},
}.items():
    module = types.ModuleType(name)
    module.__dict__.update(members)
    sys.modules[name] = module
sys.modules["litellm.proxy.proxy_server"] = proxy

sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT / "gateway"))
import ollama_target as target  # noqa: E402

target.log.disabled = True


class Addresses(unittest.TestCase):
    def setUp(self):
        os.environ["OLLAMA_BASE_URL"] = DEFAULT
        os.environ["OLLAMA_ALLOWED_HOSTS"] = ""

    def reason(self, value):
        with self.assertRaises(target.Refused) as refused:
            target.normalize(value)
        return refused.exception.args[0]

    def test_accepts_private_addresses(self):
        for value, expected in {
            "192.168.1.50": "http://192.168.1.50:11434",
            " 10.0.0.7:8080 ": "http://10.0.0.7:8080",
            "http://172.20.1.2:11434/": "http://172.20.1.2:11434",
            "https://192.168.1.50": "https://192.168.1.50:443",
            "100.101.102.103": "http://100.101.102.103:11434",
            "http://[fd00:0::5]:11434": "http://[fd00::5]:11434",
            "HTTP://Host.Docker.Internal:11434": DEFAULT,
        }.items():
            self.assertEqual(target.normalize(value), expected)

    def test_refuses_everything_that_could_leave_the_network(self):
        for value in (
            "8.8.8.8",
            "example.com",
            "ollama",
            "http://169.254.169.254/",  # cloud metadata
            "192.168.1.50.evil.example",
            "http://[::ffff:8.8.8.8]:11434",
            "http://[2001:db8::1]:11434",
            "3232235826",  # 192.168.1.50 as one number
            "0300.0250.1.50",
        ):
            self.assertEqual(self.reason(value), "host_not_allowed", value)

    def test_loopback_is_the_gateway_itself(self):
        for value in ("localhost", "127.0.0.1:4000", "http://[::1]:4000", "0.0.0.0"):
            self.assertEqual(self.reason(value), "loopback", value)

    def test_refuses_anything_but_an_address(self):
        for value in (
            None,
            7,
            "",
            "x" * 301,
            "file:///etc/passwd",
            "ftp://192.168.1.50",
            "http://user:pw@192.168.1.50",
            "http://192.168.1.50/api/delete",
            "http://192.168.1.50?x=1",
            "http://192.168.1.50#x",
            "http://192.168.1.50:99999",
            "http://192.168.1.50:0",
            "http://192.168.1.50\\@8.8.8.8",
            "http://192.168.1.50 8.8.8.8",
            "http://[fd00::5%25eth0]",
            "http://",
        ):
            self.assertEqual(self.reason(value), "invalid", value)

    def test_named_hosts_come_from_the_environment(self):
        os.environ["OLLAMA_ALLOWED_HOSTS"] = "ollama.lan, 203.0.113.9"
        self.assertEqual(target.normalize("ollama.lan"), "http://ollama.lan:11434")
        self.assertEqual(target.normalize("203.0.113.9:80"), "http://203.0.113.9:80")
        self.assertEqual(self.reason("x.ollama.lan"), "host_not_allowed")


class Calls(unittest.TestCase):
    def setUp(self):
        os.environ["OLLAMA_BASE_URL"] = DEFAULT
        table.rows.clear()
        table.fail = False
        self.target = target.OllamaTarget()

    def call(self, **kwargs):
        return asyncio.run(self.target.async_pre_call_deployment_hook(kwargs, None))

    def test_routes_are_in_front_of_those_of_litellm(self):
        self.assertEqual(app.router.routes[-1], "litellm")
        self.assertIn("/bank/ollama", app.router.routes[:-1])

    def test_only_calls_to_our_ollama_are_changed(self):
        self.assertIsNone(self.call(api_base=DEFAULT, model="m"))
        asyncio.run(self.target.save("http://192.168.1.50:11434"))
        changed = self.call(api_base=DEFAULT, api_key="secret of the first server", model="m")
        self.assertEqual(changed, {"api_base": "http://192.168.1.50:11434", "api_key": "ollama", "model": "m"})
        self.assertIsNone(self.call(api_base="https://api.example.com", api_key="k"))
        self.assertIsNone(self.call(model="m"))

    def test_the_choice_survives_a_restart_and_a_reset_removes_it(self):
        asyncio.run(self.target.save("http://192.168.1.50:11434"))
        self.target = target.OllamaTarget()
        self.assertEqual(self.call(api_base=DEFAULT)["api_base"], "http://192.168.1.50:11434")
        asyncio.run(self.target.save(None))
        self.assertEqual(table.rows, {})
        self.assertIsNone(self.call(api_base=DEFAULT))

    def test_a_saved_address_is_checked_again(self):
        for value in ({"url": "http://8.8.8.8:11434"}, {"url": 5}, {}, [1]):
            table.rows[target.ROW] = json.dumps(value)
            self.target = target.OllamaTarget()
            self.assertIsNone(self.call(api_base=DEFAULT))

    def test_a_database_that_is_not_ready_is_asked_again(self):
        table.rows[target.ROW] = json.dumps({"url": "http://192.168.1.50:11434"})
        table.fail = True
        self.assertIsNone(self.call(api_base=DEFAULT))
        table.fail = False
        self.assertEqual(self.call(api_base=DEFAULT)["api_base"], "http://192.168.1.50:11434")


if __name__ == "__main__":
    unittest.main()
