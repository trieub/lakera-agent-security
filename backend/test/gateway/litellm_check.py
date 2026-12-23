"""End-to-end check of PII redaction in the real LiteLLM image (ADR 0015). `main-stable` moves, and an upgrade may
change when hooks run or what gets logged, which the unit tests cannot see.

LiteLLM starts from this repository's entrypoint and config, without network access. Ollama, Lakera, Langfuse and one
MCP server are stand-ins in this process that record what they receive. Run by `./scripts/verify.sh --docker`, or:

docker run --rm --network none -v "$PWD:/repo:ro" --entrypoint python3 ghcr.io/berriai/litellm:main-stable \
  /repo/backend/test/gateway/litellm_check.py
"""

import json
import os
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import yaml

OLLAMA, LAKERA, LANGFUSE, MCP, OTHER = 9001, 9002, 9003, 9004, 9005
BACKEND_KEY = "sk-backend-1234567890"
KEY = "sk-check-1234567890123456"
NAME, PHONE, ACCOUNT, CARD = "Trần Quốc Bảo", "0900000002", "9990000201", "4111 1111 1111 1111"
CONTEXT = {"key": "context-key-" * 4, "names": [NAME], "accounts": [ACCOUNT], "ids": []}
SECRETS = [NAME, PHONE, ACCOUNT, CARD, CONTEXT["key"]]
MESSAGE = f"{NAME}, sđt {PHONE}, tài khoản {ACCOUNT}, thẻ {CARD}"
received = {port: [] for port in (OLLAMA, LAKERA, LANGFUSE, MCP, OTHER)}
headers = {port: [] for port in received}
failures = []


def check(label, passed, detail=""):
    print(f"  {'✓' if passed else '✗'} {label}" + ("" if passed else f": {detail}"))
    if not passed:
        failures.append(label)


def found(port):
    """Original values a stand-in received, written plainly or with \\uXXXX escapes."""
    everything = "\n".join(received[port])
    return [s for s in SECRETS if s in everything or json.dumps(s)[1:-1] in everything]


def ollama_answer(body):
    last = [message for message in body["messages"] if message["role"] == "user"][-1]["content"]
    if body.get("tools"):
        call = {"function": {"name": "find", "arguments": {"q": last}}}
        messages = [{"role": "assistant", "content": "", "tool_calls": [call]}]
    else:
        text = f"Bạn viết: {last}"
        messages = [{"role": "assistant", "content": text[i : i + 3]} for i in range(0, len(text), 3)]
    end = {"model": "m", "done": True, "done_reason": "stop", "prompt_eval_count": 1, "eval_count": 1}
    if not body.get("stream"):
        content = "".join(message["content"] for message in messages)
        return {**end, "message": {**messages[0], "content": content}}
    lines = [{"model": "m", "message": message, "done": False} for message in messages]
    return "\n".join(map(json.dumps, [*lines, {**end, "message": {"role": "assistant", "content": ""}}])) + "\n"


def mcp_answer(body):
    method = body.get("method")
    if method == "initialize":
        info = {"name": "check", "version": "1"}
        result = {"protocolVersion": body["params"]["protocolVersion"], "capabilities": {"tools": {}}, "serverInfo": info}
    elif method == "tools/list":
        result = {"tools": [{"name": "profile", "description": "d", "inputSchema": {"type": "object"}}]}
    else:
        profile = {"fullName": NAME, "phone": PHONE, "number": ACCOUNT}
        result = {"content": [{"type": "text", "text": json.dumps(profile, ensure_ascii=False)}], "isError": False}
    return {"jsonrpc": "2.0", "id": body.get("id"), "result": result}


class StandIn(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *_):
        pass

    def reply(self, body, status=200):
        data = (body if isinstance(body, str) else json.dumps(body)).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/x-ndjson" if isinstance(body, str) else "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == "/api/tags" and self.server.server_port in (OLLAMA, OTHER):
            self.reply({"models": [{"name": "gpt-oss:20b", "digest": "not for the backend"}]})
        else:
            self.reply({"error": "GET"}, 405 if self.server.server_port == MCP else 200)

    do_DELETE = do_GET

    def do_POST(self):
        text = self.rfile.read(int(self.headers.get("Content-Length") or 0)).decode("utf-8", "replace")
        port = self.server.server_port
        received[port].append(text)
        headers[port].append(dict(self.headers))
        if port in (OLLAMA, OTHER) and self.path == "/api/embed":
            self.reply({"embeddings": [[0.1, 0.2]]})
        elif port in (OLLAMA, OTHER) and self.path != "/api/chat":
            self.reply({})  # LiteLLM also asks for model details
        elif port in (OLLAMA, OTHER):
            self.reply(ollama_answer(json.loads(text)))
        elif port == LAKERA:
            self.reply({"flagged": False, "payload": [], "breakdown": []})
        elif port == LANGFUSE:
            self.reply({"successes": [], "errors": []}, 207)
        elif "id" in json.loads(text):
            self.reply(mcp_answer(json.loads(text)))
        else:
            self.reply("", 202)


def post(path, body, headers=None, method="POST"):
    headers = {"Content-Type": "application/json", "Authorization": f"Bearer {KEY}", **(headers or {})}
    data = None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(f"http://127.0.0.1:4000{path}", data, headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            return response.status, response.read().decode()
    except urllib.error.HTTPError as error:
        return error.code, error.read().decode()


def deltas(stream):
    for line in stream.splitlines():
        if line.startswith("data: {"):
            for choice in json.loads(line[6:]).get("choices", []):
                yield choice["delta"]


def chat(model, **extra):
    messages = [{"role": "system", "content": f"Khách hàng: {NAME}"}, {"role": "user", "content": MESSAGE}]
    metadata = {"session_id": "s1", "trace_id": "a" * 32, "trace_name": "check"}
    body = {"model": model, "stream": True, "messages": messages, "metadata": metadata, "bank_redaction": CONTEXT}
    return post("/v1/chat/completions", {**body, **extra})


def wait_for(condition, seconds):
    deadline = time.time() + seconds
    while time.time() < deadline and not condition():
        time.sleep(0.3)
    return condition()


def ready():
    try:
        return urllib.request.urlopen("http://127.0.0.1:4000/health/liveliness", timeout=2).status == 200
    except OSError:
        return False


def start():
    for port in received:
        threading.Thread(target=ThreadingHTTPServer(("127.0.0.1", port), StandIn).serve_forever, daemon=True).start()
    os.makedirs("/tmp/gateway", exist_ok=True)
    with open("/repo/gateway/config.yaml", encoding="utf-8") as file:
        config = yaml.safe_load(file)
    # Only what needs the rest of the stack is replaced: database, agent and MCP addresses.
    config.pop("agents")
    config["mcp_servers"] = {"bank": {"url": f"http://127.0.0.1:{MCP}/mcp", "transport": "http"}}
    config["general_settings"] = {"master_key": KEY}
    with open("/tmp/gateway/config.yaml", "w", encoding="utf-8") as file:
        yaml.safe_dump(config, file)
    for name in ("guardrails.yaml", "pii_redaction.py", "ollama_target.py", "entrypoint.sh"):
        with open(f"/repo/gateway/{name}", encoding="utf-8") as source, open(f"/tmp/gateway/{name}", "w") as target:
            target.write(source.read().replace("exec /app/docker-entrypoint.sh", "exec litellm"))
    environment = {
        "GATEWAY_CONFIG_DIR": "/tmp/gateway",
        "GATEWAY_CONFIG_OUT": "/tmp/litellm-config.yaml",
        "OLLAMA_BASE_URL": f"http://127.0.0.1:{OLLAMA}",
        "OLLAMA_API_KEY": "key-of-the-first-server",
        "OLLAMA_ALLOWED_HOSTS": "localhost",
        "BANK_BACKEND_KEY": BACKEND_KEY,
        "LAKERA_API_KEY": "check",
        "LAKERA_PROJECT_ID": "check",
        "LAKERA_API_BASE": f"http://127.0.0.1:{LAKERA}",
        "LANGFUSE_HOST": f"http://127.0.0.1:{LANGFUSE}",
        "LANGFUSE_PUBLIC_KEY": "pk",
        "LANGFUSE_SECRET_KEY": "sk",
        "LANGFUSE_FLUSH_INTERVAL": "1",
        "LITELLM_LOCAL_MODEL_COST_MAP": "True",
        "LITELLM_LOG": "ERROR",
    }
    with open("/tmp/gateway.log", "w") as log:
        return subprocess.Popen(
            ["sh", "/tmp/gateway/entrypoint.sh"], env={**os.environ, **environment}, stdout=log, stderr=log
        )


def ollama(method, path="", body=None, key=BACKEND_KEY):
    status, answer = post(f"/bank/ollama{path}", body, {"Authorization": f"Bearer {key}"}, method)
    return status, json.loads(answer)


def check_target():
    """The Console changes the address of Ollama while LiteLLM runs (ADR 0020)."""
    print("address of Ollama")
    first, other = f"http://127.0.0.1:{OLLAMA}", f"http://localhost:{OTHER}"
    check("only the backend key is accepted", ollama("GET", key=KEY)[0] == 403)
    _, state = ollama("GET")
    check("starts with the address of the environment", state["url"] == first and state["check"]["ok"], state)
    check("only model names are returned", state["check"] == {"ok": True, "installed": ["gpt-oss:20b"]}, state)
    for url, reason in (
        ("http://169.254.169.254/", "host_not_allowed"),
        ("8.8.8.8", "host_not_allowed"),
        ("http://ollama.example.com", "host_not_allowed"),
        ("127.0.0.5:11434", "loopback"),
        ("http://user:pw@localhost", "invalid"),
        ("http://localhost/api/delete", "invalid"),
        ("file:///etc/passwd", "invalid"),
        (None, "invalid"),
    ):
        status, answer = ollama("PUT", body={"url": url})
        check(f"{url} is refused", status == 400 and answer["detail"] == reason, answer)
    status, answer = ollama("PUT", body={"url": f"localhost:{LANGFUSE}"})
    check("a server that is not Ollama is not saved", answer["check"]["reason"] == "not_ollama", answer)
    check("the address did not change", ollama("GET")[1]["url"] == first)

    before = len(received[OLLAMA])
    status, answer = ollama("PUT", body={"url": f"localhost:{OTHER}"})
    check("another server is saved", answer.get("saved") and answer["url"] == other, answer)
    _, stream = chat("bank-chat/gpt-oss:20b")
    check("chat uses it", "Bạn viết" in "".join(d.get("content") or "" for d in deltas(stream)), stream[:600])
    chat("ollama/gpt-oss:20b", stream=False)
    status, answer = post("/v1/embeddings", {"model": "bank-rag/bge-m3", "input": ["x"]})
    check("embeddings use it", status == 200, answer[:300])
    status, answer = post("/health?model=bank-chat/gpt-oss:20b", None, method="GET")
    check("health checks use it", json.loads(answer)["healthy_count"] == 1, answer[:300])
    check("it received four requests", len(received[OTHER]) >= 4, len(received[OTHER]))
    check("the first server received nothing", len(received[OLLAMA]) == before, received[OLLAMA][before:])
    check("it still receives codes only", not found(OTHER), found(OTHER))
    check("the key of the first server stays there", "key-of-the-first" not in str(headers[OTHER]))
    ollama("DELETE")
    chat("bank-chat/gpt-oss:20b")
    check("a reset returns to the environment", len(received[OLLAMA]) > before and ollama("GET")[1]["url"] == first)


def main():
    gateway = start()
    if not wait_for(lambda: ready() or gateway.poll() is not None, 90) or gateway.poll() is not None:
        with open("/tmp/gateway.log") as log:
            sys.exit(f"LiteLLM did not start:\n{log.read()[-3000:]}")

    for model in ("bank-chat/gpt-oss:20b", "ollama/gpt-oss:20b"):
        print(model)
        _, stream = chat(model)
        texts = [delta["content"] for delta in deltas(stream) if delta.get("content")]
        check("streamed answer has the real values", "".join(texts) == f"Bạn viết: {MESSAGE}", stream[:600])
        check("text still arrives in pieces", len(texts) > 8, len(texts))
        _, answer = chat(model, stream=False)
        check("complete answer has the real values", MESSAGE in answer, answer[:600])
        function = {"name": "find", "parameters": {"type": "object", "properties": {"q": {"type": "string"}}}}
        _, stream = chat(model, tools=[{"type": "function", "function": function}])
        calls = [call["function"].get("arguments") or "" for d in deltas(stream) for call in d.get("tool_calls") or []]
        check("tool arguments have the real values", calls and json.loads("".join(calls)) == {"q": MESSAGE}, stream[:600])
    check("the model received codes only", "[PHONE_" in "".join(received[OLLAMA]) and not found(OLLAMA), found(OLLAMA))
    # Lakera must keep reading the original, or its PII detectors find nothing.
    check("Lakera received the original text", PHONE in found(LAKERA), found(LAKERA))

    print("requests that must not reach the model")
    served = len(received[OLLAMA])
    model = "ollama/gpt-oss:20b"
    messages = [{"role": "user", "content": MESSAGE}]
    for path, body, expected in (
        ("/v1/responses", {"input": MESSAGE}, 400),
        ("/v1/messages", {"max_tokens": 9, "messages": messages}, 400),
        ("/v1/completions", {"prompt": MESSAGE}, 400),
        ("/v1/chat/completions", {"messages": [*messages, 7]}, 503),
    ):
        status, answer = post(path, {"model": model, **body})
        check(f"{path} answers {expected}", status == expected and not any(s in answer for s in SECRETS), answer[:300])
    check("nothing was sent", len(received[OLLAMA]) == served)
    off = {"disable_global_guardrails": True}
    chat(model, **off, metadata=off, guardrails=[])
    check("a request cannot switch redaction off", len(received[OLLAMA]) > served and not found(OLLAMA), found(OLLAMA))

    check_target()

    print("logs")
    accept = {"Accept": "application/json, text/event-stream"}
    call = {"name": "bank-profile", "arguments": {"q": f"{PHONE}"}}
    _, answer = post("/mcp/", {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": call}, accept)
    check("an MCP result passes through unchanged", PHONE in answer and ACCOUNT in answer, answer[:600])
    logged = lambda: "\n".join(received[LANGFUSE])  # noqa: E731
    # "t: [NAME_" ends "Bạn viết: [NAME_…", which Langfuse receives with \\uXXXX escapes.
    complete = wait_for(lambda: all(part in logged() for part in ("t: [NAME_", '"q": "[PHONE]"')), 15)
    check("Langfuse received masked answers and MCP calls", complete, logged()[-1500:])
    check("Langfuse received no original value", not found(LANGFUSE), found(LANGFUSE))
    with open("/tmp/gateway.log") as log:
        text = log.read()
    check("the gateway log has no original value", not any(secret in text for secret in SECRETS))
    gateway.kill()
    sys.exit(f"\n{len(failures)} failed" if failures else 0)


main()
