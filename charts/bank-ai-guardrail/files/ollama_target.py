"""Address of Ollama, changeable from the Console while LiteLLM runs (ADR 0020).

- Every model in config.yaml has `api_base: os.environ/OLLAMA_BASE_URL`. The hook below replaces that address in each
  call, also for embeddings and health checks, once another one was saved. `.env` stays the starting value.
- Only the backend may read or change it: the routes compare the key with BANK_BACKEND_KEY.
- The address must be a private IP address, this Docker host, or a host from the environment. The Console has no
  sign-in, so it must not be able to send conversations to the internet.
- The choice is one row in LiteLLM's own database. Without a database it lasts until the restart.
"""

import hmac
import ipaddress
import json
import logging
import os
import re
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, HTTPException, Request

from litellm.integrations.custom_logger import CustomLogger

ROW = "bank_ollama_target"  # param_name in LiteLLM_Config; LiteLLM reads only the names it knows
DOCKER_HOST = "host.docker.internal"
PORT = 11434
PROBE_TIMEOUT = 4.0
MAX_ANSWER_BYTES = 2_000_000
MAX_MODELS = 200
PRIVATE = [
    ipaddress.ip_network(net)
    for net in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "100.64.0.0/10", "fc00::/7")
]
_HOST = re.compile(r"[a-z0-9]([a-z0-9.\-]{0,251}[a-z0-9])?\Z")
log = logging.getLogger("bank.ollama_target")


class Refused(ValueError):
    """The address cannot be used; `args[0]` is a reason the backend translates."""


def default_url():
    return os.environ.get("OLLAMA_BASE_URL", "")


def _host_of(url):
    try:
        return (urlsplit(url).hostname or "").lower()
    except ValueError:
        return ""


def local_url():
    """Ollama on the machine that runs Docker."""
    return default_url().rstrip("/") if _host_of(default_url()) == DOCKER_HOST else f"http://{DOCKER_HOST}:{PORT}"


def _allowed(host):
    named = {DOCKER_HOST, _host_of(default_url())}
    named.update(part.strip().lower() for part in os.environ.get("OLLAMA_ALLOWED_HOSTS", "").split(","))
    if host in named - {""}:
        return
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        # Inside the container this would be the gateway itself, never the machine of the user.
        raise Refused("loopback" if host == "localhost" else "host_not_allowed") from None
    if address.is_loopback or address.is_unspecified:
        raise Refused("loopback")
    if not any(address in net for net in PRIVATE if net.version == address.version):
        raise Refused("host_not_allowed")


def normalize(value):
    """`192.168.1.50`, `192.168.1.50:11434` or a full URL -> scheme://host:port."""
    text = value.strip() if isinstance(value, str) else ""
    if not text or len(text) > 300:
        raise Refused("invalid")
    if "://" not in text:
        text = f"http://{text}"
    try:
        parts = urlsplit(text)
        host, port = (parts.hostname or "").lower(), parts.port
    except ValueError:
        raise Refused("invalid") from None
    extra = parts.username or parts.password or parts.query or parts.fragment or parts.path not in ("", "/")
    if parts.scheme not in ("http", "https") or extra or not host or port == 0:
        raise Refused("invalid")
    if ":" in host:
        try:
            host = str(ipaddress.IPv6Address(host if "%" not in host else ""))
        except ValueError:
            raise Refused("invalid") from None
    elif not _HOST.match(host):
        raise Refused("invalid")
    _allowed(host)
    port = port or (443 if parts.scheme == "https" else PORT)
    return f"{parts.scheme}://{f'[{host}]' if ':' in host else host}:{port}"


async def installed_models(url):
    """Models of the Ollama at this address. Nothing else of the answer leaves this function."""
    try:
        async with httpx.AsyncClient(timeout=PROBE_TIMEOUT, trust_env=False, follow_redirects=False) as client:
            async with client.stream("GET", f"{url.rstrip('/')}/api/tags") as response:
                if response.status_code != 200:
                    raise Refused("not_ollama")
                body = b""
                async for chunk in response.aiter_bytes():
                    body += chunk
                    if len(body) > MAX_ANSWER_BYTES:
                        raise Refused("not_ollama")
        models = json.loads(body)["models"]
        names = [model["name"] for model in models if isinstance(model.get("name"), str)]
    except httpx.TimeoutException:
        raise Refused("timeout") from None
    except httpx.HTTPError:
        raise Refused("unreachable") from None
    except (ValueError, KeyError, TypeError, AttributeError) as error:
        raise error if isinstance(error, Refused) else Refused("not_ollama") from None
    return sorted(name[:100] for name in names)[:MAX_MODELS]


class OllamaTarget(CustomLogger):
    def __init__(self):
        super().__init__()
        self._url = None  # None: the address from the environment
        self._loaded = False

    @staticmethod
    def _table():
        from litellm.proxy import proxy_server

        client = proxy_server.prisma_client
        return client.db.litellm_config if client else None

    async def url(self):
        """The saved address, or None. Read once; every change goes through this process (one worker, one replica)."""
        if not self._loaded:
            try:
                table = self._table()
                row = await table.find_unique(where={"param_name": ROW}) if table else None
                value = row.param_value if row else None
                value = json.loads(value) if isinstance(value, str) else value
                # Checked again: the allowed hosts may have changed since it was saved.
                self._url = normalize(value["url"]) if value else None
                self._loaded = True
            except (Refused, KeyError, TypeError, ValueError):
                log.error("the saved Ollama address is not usable; using OLLAMA_BASE_URL")
                self._loaded = True
            except Exception as error:  # database not ready yet: try again on the next call
                log.error("cannot read the Ollama address: %s", type(error).__name__)
        return self._url

    async def save(self, url):
        table = self._table()
        if table and url:
            value = json.dumps({"url": url})
            row = {"create": {"param_name": ROW, "param_value": value}, "update": {"param_value": value}}
            await table.upsert(where={"param_name": ROW}, data=row)
        elif table:
            await table.delete_many(where={"param_name": ROW})
        self._url, self._loaded = url, True

    async def async_pre_call_deployment_hook(self, kwargs, call_type):
        if not default_url() or kwargs.get("api_base") != default_url():
            return None
        url = await self.url()
        # The key from the environment belongs to the server in the environment and is not sent to another one.
        return {**kwargs, "api_base": url, "api_key": "ollama"} if url else None


handler = OllamaTarget()
router = APIRouter(include_in_schema=False)


async def _body(request: Request):
    expected = os.environ.get("BANK_BACKEND_KEY", "")
    given = request.headers.get("authorization", "")
    if not expected or not hmac.compare_digest(given.encode(), f"Bearer {expected}".encode()):
        raise HTTPException(403, "forbidden")
    if request.method in ("GET", "DELETE"):
        return {}
    try:
        body = await request.json()
    except ValueError:
        body = None
    if not isinstance(body, dict):
        raise HTTPException(400, "invalid")
    return body


async def _state(**extra):
    url = await handler.url()
    return {"url": url or default_url().rstrip("/"), "default": default_url().rstrip("/"), "local": local_url(), **extra}


async def _checked(url):
    try:
        return {"ok": True, "installed": await installed_models(url)}
    except Refused as error:
        return {"ok": False, "reason": error.args[0]}


def _normalized(body):
    try:
        return normalize(body.get("url"))
    except Refused as error:
        raise HTTPException(400, error.args[0]) from None


@router.get("/bank/ollama")
async def read(request: Request):
    await _body(request)
    state = await _state()
    return {**state, "check": await _checked(state["url"])}


@router.post("/bank/ollama/check")
async def check(request: Request):
    url = _normalized(await _body(request))
    return {"url": url, "check": await _checked(url)}


@router.put("/bank/ollama")
async def change(request: Request):
    """Saves an address that answers. An address that does not leaves the current one in use."""
    url = _normalized(await _body(request))
    result = await _checked(url)
    if result["ok"]:
        await handler.save(None if url == default_url().rstrip("/") else url)
    return await _state(check=result, saved=result["ok"])


@router.delete("/bank/ollama")
async def reset(request: Request):
    await _body(request)
    await handler.save(None)
    return await _state()


def register():
    from litellm.proxy.proxy_server import app

    # In front of LiteLLM's own routes, some of which match any path.
    app.router.routes[:0] = router.routes


register()
