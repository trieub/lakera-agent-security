"""PII redaction for every chat completion that goes through LiteLLM (ADR 0015).

The model and the logs see codes such as [PHONE_KXQTRB]; the calling service gets the real values back.

- One value has one code for the whole conversation: the code is an HMAC of the value under a conversation key.
- The table that turns codes back into values lives only in this process, for as long as the request does. It is never
  written to request metadata, which LiteLLM forwards to Langfuse.
- A turn in which Lakera flagged personal data (ADR 0024) also masks the values Lakera found, and its answer keeps the
  codes. Tool arguments still get the real values, or the tools could not work.
- Any failure rejects the request. The original text is never sent on, and it is removed from the failure log.

`backend/lib/observability/redact.js` is the same masker for backend traces. Both run the cases in
`backend/test/fixtures/redaction-cases.json`; change them together.
"""

import copy
import hashlib
import hmac
import json
import re
import secrets
import unicodedata
import weakref

from fastapi import HTTPException

from litellm.integrations.custom_guardrail import CustomGuardrail

# Request field set by the backend: {"key", "names", "accounts", "ids", "flagged": [{"kind", "text"}], "restore"}. Removed
# before anything else sees the request.
CONTEXT_FIELD = "bank_redaction"
TYPES = ("NAME", "PHONE", "EMAIL", "IDCARD", "CARD", "ACCOUNT", "PRIVATE")
# No vowels and no digits: a code never reads as a word and never looks like a number to the detectors.
ALPHABET = "BCDFGHJKLMNPQRSTVWXZ"
CODE_LENGTH = 6
WITHHELD = "[content withheld]"
NOTE = (
    "Personal data in this conversation is replaced by codes such as [PHONE_XXXXXX]. Each code stands for one real "
    "value, and the user sees that value instead of the code. When you need the value, copy its code exactly, brackets "
    "included. Never guess, decode, shorten or explain a code."
)
NOTE_KEPT = (
    "Personal data in this conversation is replaced by codes such as [PHONE_XXXXXX]. Each code stands for one real "
    "value. The user sees the code, not the value. Where the value belongs, copy its code exactly, brackets included. "
    "Never guess, decode, shorten or explain a code."
)

# ---------- Detection. Patterns run on a folded copy of the text: lower case, no accents, ASCII digits. ----------
# What people put between digits: a dot, dash, slash or underscore, a few spaces, or one line break.
_S = r"(?:[ \t]{0,3}[.\-_/][ \t]{0,3}|[ \t]{1,3}|\n)?"
_NOT_MONEY = r"(?! ?(?:vnd|dong\b|usd|trieu|ty\b|nghin|d\b|%))"
_ID_WORD = (
    r"(?:cccd|cmnd|cmt\b|can cuoc|chung minh nhan dan|chung minh thu|dinh danh|ho chieu|passport|id card|id number|"
    r"idnumber|id_number|national id|\bssn\b|social security|an sinh xa hoi)"
)
_JSON_VALUE = r'\\?"\s*:\s*\\?"'
_NAME_KEY = (
    r"(?:fullname|full_name|customername|customer_name|accountname|account_name|beneficiaryname|beneficiary_name|"
    r"hoten|ho_ten)"
)

PATTERNS = [
    ("EMAIL", re.compile(r"(?<![a-z0-9._%+\-])([a-z0-9._%+\-]{1,64}@[a-z0-9\-]{1,63}(?:\.[a-z0-9\-]{1,63}){1,6})")),
    ("NAME", re.compile(r'\\?"' + _NAME_KEY + _JSON_VALUE + r'([^"\\]{2,80})')),
    ("CARD", re.compile(rf"(?<!\d)([2-6]\d{{3}}(?:{_S}\d{{4}}){{2}}{_S}\d{{1,7}}|3[47]\d{{2}}{_S}\d{{6}}{_S}\d{{5}})(?!\d)")),
    ("IDCARD", re.compile(_ID_WORD + rf"[^0-9\n]{{0,24}}?(\d(?:{_S}\d){{11}}|\d(?:{_S}\d){{8}}|\b[a-z]\d{{7}})(?!\d)" + _NOT_MONEY)),
    # US Social Security number: written with dashes it needs no keyword.
    ("IDCARD", re.compile(r"(?<!\d)(?<!\d-)(\d{3}-\d{2}-\d{4})(?!-?\d)")),
    (
        "IDCARD",
        re.compile(
            r"(?<!\d)(0\d{11}|0\d{2}[ .\-]\d{3}[ .\-]\d{3}[ .\-]\d{3}|0\d{3}[ .\-]\d{4}[ .\-]\d{4}|"
            r"0\d{2}[ .\-]\d[ .\-]\d{2}[ .\-]\d{6})(?!\d)"
        ),
    ),
    (
        "ACCOUNT",
        re.compile(
            r"(?:so tai khoan|so tk\b|\bstk\b|account (?:number|no\b\.?)|accountnumber|account_number|acct(?: no\b)?)"
            r"[^0-9\n]{0,24}?(\d{6,19}|\d{3,4}(?:[ .\-]\d{3,4}){1,4})(?!\d|[ .\-]\d{3})" + _NOT_MONEY
        ),
    ),
    ("ACCOUNT", re.compile(r'\\?"number' + _JSON_VALUE + r"(\d{8,19})(?!\d)")),
    ("ACCOUNT", re.compile(r"(?<!so du )(?:tai khoan|\btk|\baccount)(?: so)? ?:? ?(\d{8,19})(?!\d)" + _NOT_MONEY)),
    (
        "PHONE",
        re.compile(rf"((?:\(?\+84\)?|(?<!\d)0084){_S}(?:\(0\)|0)?{_S}[2-9](?:{_S}\d){{8,9}})(?!\d)"),
    ),
    ("PHONE", re.compile(rf"(?<!\d)(?<!\d[.,])(\(0\d{{2,3}}\)(?:{_S}\d){{6,8}}|0{_S}(?:[35789](?:{_S}\d){{8}}|2(?:{_S}\d){{9}}))(?!\d)")),
    (
        "PHONE",
        re.compile(
            r"(?:sdt|dien thoai|di dong|phone|mobile|zalo|hotline|\btel)[^0-9\n]{0,16}?"
            rf"(84{_S}[35789](?:{_S}\d){{8}})(?!\d)"
        ),
    ),
]
# Technical identifiers: their digit runs are not phone or card numbers.
_IDENTIFIER = re.compile(
    r"(?<![0-9a-z])(?:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|(?=[0-9]*[a-f])[0-9a-f]{16,})(?![0-9a-z])"
)
_NOT_A_PHONE = re.compile(r"\d{1,2} ?[ .\-/] ?\d{1,2} ?[ .\-/] ?(?:19|20)\d{2}(?!\d)|0\.\d+$")  # a date or a decimal
_CODE = re.compile(rf"\[?(?<![A-Za-z0-9_])((?:{'|'.join(TYPES)})_[{ALPHABET}]{{{CODE_LENGTH}}})(?![A-Za-z0-9_])\]?")
_MAX_CODE = max(map(len, TYPES)) + CODE_LENGTH + 3


def fold(text):
    """Return (folded text, index of each folded character in the original text)."""
    if text.isascii():
        return text.lower(), None
    out, index = [], []
    for i, char in enumerate(text):
        if char < "\x80":
            out.append(char.lower())
            index.append(i)
            continue
        for part in unicodedata.normalize("NFKD", char):
            category = unicodedata.category(part)
            if category in ("Mn", "Me", "Cf"):  # accents, zero-width and direction marks
                continue
            if category == "Nd":
                part = str(unicodedata.digit(part))
            elif category == "Pd":
                part = "-"
            elif category == "Zs":
                part = " "
            elif part in "đĐ":
                part = "d"
            for lower in part.lower():
                out.append(lower)
                index.append(i)
    return "".join(out), index


def _original_span(text, index, start, end):
    if index is None:
        return start, end
    first, last = index[start], index[end - 1] + 1
    while last < len(text) and unicodedata.category(text[last]) in ("Mn", "Me"):
        last += 1
    return first, last


def _digits(value):
    return re.sub(r"\D", "", value)


def _luhn(digits):
    total = 0
    for position, digit in enumerate(reversed(digits)):
        number = int(digit) * (2 if position % 2 else 1)
        total += number - 9 if number > 9 else number
    return total % 10 == 0


def canonical(kind, folded):
    """The form that decides whether two spellings are the same value."""
    if kind == "NAME":
        return re.sub(r"[\s._\-]", "", folded)
    if kind == "EMAIL":
        return folded
    if kind == "PRIVATE":
        return " ".join(folded.split())
    if kind == "PHONE":
        digits = _digits(folded)
        for prefix in ("0084", "84"):
            if digits.startswith(prefix):
                return "0" + digits[len(prefix) :].lstrip("0")
        return digits
    return re.sub(r"[^0-9a-z]", "", folded)


def _accept(kind, folded):
    if kind == "CARD":
        digits = _digits(folded)
        grouped = len(digits) == 16 and bool(re.fullmatch(r"\d{4}(?:\D+\d{4}){3}", folded))
        return 13 <= len(digits) <= 19 and (grouped or _luhn(digits))
    if kind == "PHONE":
        return not _NOT_A_PHONE.match(folded)
    if kind == "NAME":
        return bool(re.search(r"[a-z]", folded))
    return True


def detect(folded):
    """Yield (kind, start, end) for every value the patterns recognise, most specific pattern first."""
    skip = [match.span() for match in _IDENTIFIER.finditer(folded)]
    for kind, pattern in PATTERNS:
        position = 0
        while match := pattern.search(folded, position):
            start, end = match.span(1)
            if any(start < b and end > a for a, b in skip) or not _accept(kind, folded[start:end]):
                position = match.start() + 1
                continue
            yield kind, start, end
            position = end


def _literal(kind, value, folded):
    """Pattern that finds a known value elsewhere, or None if it is too short to be safe to mask everywhere."""
    if kind == "NAME":
        words = folded.split()
        if len(words) < 2 and len(value) < 5:  # "An" is also an ordinary syllable
            return None
        return r"(?<![a-z0-9])" + r"[\s._\-]{0,5}".join(map(re.escape, words)) + r"(?![a-z0-9])"
    if kind == "PRIVATE":
        words = r"\s{1,3}".join(map(re.escape, value.split()))
        return rf"(?<![a-z0-9]){words}(?![a-z0-9])" if len(value) >= 4 else None
    if len(value) < 6:
        return None
    if kind == "EMAIL":
        return r"(?<![a-z0-9._%+\-])" + re.escape(value) + r"(?![a-z0-9\-])"
    return (r"(?<!\d)" if value[0].isdigit() else r"(?<![0-9a-z])") + _S.join(map(re.escape, value)) + r"(?!\d)"


class Redactor:
    """Codes for one conversation. `values` maps a code to the text it replaced and must never leave the process."""

    def __init__(self, key=None, names=(), accounts=(), ids=(), flagged=(), restore=True):
        self.key = (key or secrets.token_hex(32)).encode()
        self.known = {}  # canonical value -> kind
        self.surface = {}  # canonical value -> text to give back
        self.literals = {}  # canonical value -> pattern that finds it elsewhere
        self.codes = {}
        self.values = {}
        self._pattern = None
        self.restores_answer = restore is not False
        for item in flagged:
            self._remember_flagged(item["kind"], item["text"])
        for kind, items in (("NAME", names), ("ACCOUNT", accounts), ("IDCARD", ids)):
            for item in items:
                self._remember(kind, fold(item)[0].strip(), item)

    def _remember(self, kind, folded, surface):
        value = canonical(kind, folded)
        if not value or value in self.known:
            return
        self.known[value] = kind
        self.surface[value] = surface
        self.literals[value] = _literal(kind, value, folded)
        self._pattern = None

    def _remember_flagged(self, kind, text):
        """A value Lakera found: masked in the spelling Lakera saw, even where no pattern would recognise it."""
        kind = kind if kind in TYPES else "PRIVATE"
        folded = fold(text)[0].strip()
        value = canonical(kind, folded)
        if not value:
            return
        self._remember(kind, folded, text)
        usual = self.literals[value]
        exact = _literal("PRIVATE", canonical("PRIVATE", folded), folded)
        self.literals[value] = "|".join(filter(None, (usual, exact))) or None
        self._pattern = None

    def learn(self, text):
        """Collect values first, so a number seen once next to "STK" is masked wherever it appears."""
        folded, index = fold(text)
        for kind, start, end in detect(folded):
            a, b = _original_span(text, index, start, end)
            self._remember(kind, folded[start:end], text[a:b])

    def _code(self, value):
        if value in self.codes:
            return self.codes[value]
        kind, attempt = self.known[value], 0
        while True:
            digest = hmac.new(self.key, f"{kind}:{value}:{attempt}".encode(), hashlib.sha256).digest()
            code = f"{kind}_" + "".join(ALPHABET[byte % len(ALPHABET)] for byte in digest[:CODE_LENGTH])
            if code not in self.values:
                self.codes[value], self.values[code] = code, self.surface[value]
                return code
            attempt += 1

    def mask(self, text):
        if not text:
            return text
        self.learn(text)
        if not self.known:
            return text
        if self._pattern is None:
            literals = [self.literals[value] for value in sorted(self.literals, key=len, reverse=True)]
            self._pattern = re.compile("|".join(filter(None, literals)) or r"(?!)")
        folded, index = fold(text)
        spans = [(start, end, kind) for kind, start, end in detect(folded)]
        spans += [(match.start(), match.end(), None) for match in self._pattern.finditer(folded)]
        # Longest match first: a card number wins over the phone-shaped digits inside it.
        chosen = []
        for start, end, kind in sorted(spans, key=lambda span: (span[0] - span[1], span[0])):
            if all(end <= a or start >= b for a, b, _ in chosen):
                chosen.append((start, end, kind))
        out, position = [], 0
        for start, end, kind in sorted(chosen):
            a, b = _original_span(text, index, start, end)
            out += [text[position:a], f"[{self._code(self._value(kind, folded[start:end]))}]"]
            position = b
        return "".join(out) + text[position:]

    def _value(self, kind, folded):
        kinds = (kind,) if kind else ("NAME", "EMAIL", "IDCARD", "PHONE", "PRIVATE")
        return next(value for value in (canonical(k, folded) for k in kinds) if value in self.known)

    def restore(self, text, escape=False):
        """Put values back. Only codes issued for this request are known; any other code stays as typed."""

        def value(match):
            original = self.values.get(match.group(1))
            if original is None:
                return match.group(0)
            restored = json.dumps(original, ensure_ascii=False)[1:-1] if escape else original
            return restored if match.group(0).startswith("[") else restored + ("]" if match.group(0).endswith("]") else "")

        return _CODE.sub(value, text)


def _maybe_code(tail):
    """True when the tail could still grow into a code."""
    body = tail[1:] if tail.startswith("[") else tail
    if not body:
        return True
    for kind in TYPES:
        prefix = f"{kind}_"
        if prefix.startswith(body):
            return True
        if body.startswith(prefix):
            code = body[len(prefix) :]
            return len(code) <= CODE_LENGTH and all(char in ALPHABET for char in code)
    return False


class StreamRestorer:
    """Restores one text stream. Holds back only an ending that may be the first part of a code."""

    def __init__(self, redactor, escape=False):
        self.redactor, self.escape, self.held, self.last = redactor, escape, "", ""

    def push(self, text, final=False):
        text = self.held + text
        cut = len(text)
        if not final:
            for start in range(max(0, len(text) - _MAX_CODE), len(text)):
                before = text[start - 1] if start else self.last
                if text[start] != "[" and re.match(r"[A-Za-z0-9_]", before or " "):
                    continue
                if _maybe_code(text[start:]):
                    cut = start
                    break
        ready, self.held = text[:cut], text[cut:]
        self.last = ready[-1:] or self.last
        return self.redactor.restore(ready, self.escape) if ready else ""


# ---------- LiteLLM hooks ----------
_CHAT = {"completion", "acompletion"}
# Call types with no model answer to restore. Embeddings are indexed as written; MCP and A2A carry data between our own
# services. Their log entries are masked in `logging_hook`. Any other call type would reach a model unmasked.
_UNTOUCHED = {
    "embedding",
    "aembedding",
    "call_mcp_tool",
    "list_mcp_tools",
    "asend_message",
    "send_message",
    "asend_message_streaming",
    "send_message_streaming",
}
_LOGGED_CONTENT = (
    "messages",
    "input",
    "prompt",
    "original_response",
    "standard_logging_object",
    "additional_args",
    "complete_streaming_response",
    "async_complete_streaming_response",
    "served_output_texts",
)


def _map_strings(value, change):
    if isinstance(value, str):
        return change(value)
    if isinstance(value, dict):
        return {key: _map_strings(item, change) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return type(value)(_map_strings(item, change) for item in value) if type(value) in (list, tuple) else value
    if hasattr(value, "model_copy") and hasattr(value, "model_fields_set"):
        fields = {name: getattr(value, name, None) for name in type(value).model_fields}
        fields.update(getattr(value, "__pydantic_extra__", None) or {})
        return value.model_copy(update={name: _map_strings(item, change) for name, item in fields.items()})
    return value


def _message_texts(message, change):
    """Apply `change` to every text a message carries; returns a new message."""
    message = dict(message)
    content = message.get("content")
    if isinstance(content, str):
        message["content"] = change(content)
    elif isinstance(content, list):
        message["content"] = [
            {**part, "text": change(part["text"])} if isinstance(part, dict) and isinstance(part.get("text"), str) else part
            for part in content
        ]
    calls = message.get("tool_calls")
    if isinstance(calls, list):
        message["tool_calls"] = [
            {**call, "function": {**call["function"], "arguments": change(_plain_json(call["function"].get("arguments")))}}
            if isinstance(call, dict) and isinstance(call.get("function"), dict)
            else call
            for call in calls
        ]
    if isinstance(message.get("reasoning_content"), str):
        message["reasoning_content"] = change(message["reasoning_content"])
    return message


def _plain_json(arguments):
    """Tool arguments without \\uXXXX escapes, which would hide a name from the detectors."""
    if not isinstance(arguments, str):
        return json.dumps(arguments or {}, ensure_ascii=False)
    if "\\u" in arguments:
        try:
            return json.dumps(json.loads(arguments), ensure_ascii=False)
        except ValueError:
            return arguments
    return arguments


def _add_note(messages, note):
    for i, message in enumerate(messages):
        if message.get("role") == "system" and isinstance(message.get("content"), str):
            return [*messages[:i], {**message, "content": f"{message['content']}\n\n{note}"}, *messages[i + 1 :]]
    return [{"role": "system", "content": note}, *messages]


class PiiRedaction(CustomGuardrail):
    def __init__(self):
        super().__init__(guardrail_name="bank-pii-redaction", default_on=True)
        self._by_request = weakref.WeakKeyDictionary()  # LiteLLM logging object -> Redactor
        self._by_call_id = weakref.WeakValueDictionary()  # for log entries only

    # Not negotiable per request: `disable_global_guardrails` and similar request options do not apply.
    def should_run_guardrail(self, data, event_type):
        return getattr(event_type, "value", event_type) in ("pre_call", "post_call", "logging_only")

    # The router would run the hooks a second time around each deployment and log the restored answer.
    async def async_pre_call_deployment_hook(self, kwargs, call_type):
        return None

    async def async_post_call_success_deployment_hook(self, request_data, response, call_type):
        return None

    async def async_pre_call_hook(self, user_api_key_dict, cache, data, call_type):
        context = data.pop(CONTEXT_FIELD, None)
        if call_type in _UNTOUCHED:
            return data
        try:
            if call_type not in _CHAT:
                raise HTTPException(400, {"error": f"{call_type} is not available: it has no PII redaction"})
            request = data["litellm_logging_obj"]
            context = context if isinstance(context, dict) else {}
            redactor = Redactor(
                key=context.get("key") if isinstance(context.get("key"), str) else None,
                **{
                    field: [item for item in context.get(field) or [] if isinstance(item, str)][:50]
                    for field in ("names", "accounts", "ids")
                },
                flagged=[
                    {"kind": item.get("kind"), "text": item["text"][:200]}
                    for item in context.get("flagged") or []
                    if isinstance(item, dict) and isinstance(item.get("text"), str)
                ][:50],
                restore=context.get("restore") is not False,
            )
            messages = data["messages"]
            for message in messages:
                _message_texts(message, lambda text: redactor.learn(text) or text)
            masked = [_message_texts(message, redactor.mask) for message in messages]
            # Earlier turns may hold codes that were stored as such: the model needs the note for them, too.
            stored = any(_CODE.search(str(message.get("content") or "")) for message in messages)
            note = NOTE if redactor.restores_answer else NOTE_KEPT
            data["messages"] = _add_note(masked, note) if redactor.values or stored else masked
            self._by_request[request] = redactor
            self._by_call_id[str(data.get("litellm_call_id"))] = redactor
            return data
        except Exception as error:
            self._withhold(data)
            if isinstance(error, HTTPException):
                raise
            # The exception text may quote the message, so only its type is reported.
            raise HTTPException(503, {"error": f"PII redaction failed ({type(error).__name__}); request not sent"}) from None

    @staticmethod
    def _withhold(data):
        """LiteLLM logs rejected requests. Drop the original text from everything that log is built from."""
        withheld = [{"role": "user", "content": WITHHELD}]
        for field in ("messages", "input", "prompt", "contents", "instructions", "system"):
            if field in data:
                data[field] = withheld if field == "messages" else WITHHELD
        request = data.get("proxy_server_request")
        if isinstance(request, dict):
            request["body"] = {}
        logging_obj = data.get("litellm_logging_obj")
        if logging_obj is not None:
            logging_obj.update_messages(withheld)

    def _redactor(self, data):
        request = data.get("litellm_logging_obj")
        return self._by_request.get(request) if request is not None else None

    async def async_post_call_success_hook(self, data, user_api_key_dict, response):
        redactor = self._redactor(data)
        if redactor is None or not redactor.values or not getattr(response, "choices", None):
            return response
        # A copy: LiteLLM logs the original object, which must keep the codes.
        choices = copy.deepcopy(response.choices)
        for choice in choices:
            message = getattr(choice, "message", None)
            if message is None:
                continue
            if isinstance(message.content, str) and redactor.restores_answer:
                message.content = redactor.restore(message.content)
            for call in message.tool_calls or []:
                call.function.arguments = redactor.restore(call.function.arguments or "", escape=True)
        return response.model_copy(update={"choices": choices})

    async def async_post_call_streaming_iterator_hook(self, user_api_key_dict, response, request_data):
        redactor = self._redactor(request_data)
        if redactor is None or not redactor.values:
            async for chunk in response:
                yield chunk
            return
        streams = {}

        def restorer(*place, escape=False):
            return streams.setdefault(place, StreamRestorer(redactor, escape))

        last = None
        async for chunk in response:
            if not getattr(chunk, "choices", None):
                yield chunk
                continue
            choices = copy.deepcopy(chunk.choices)
            for choice in choices:
                delta, final = choice.delta, bool(choice.finish_reason)
                if redactor.restores_answer and (isinstance(delta.content, str) or final):
                    text = restorer(choice.index, "text").push(delta.content or "", final)
                    delta.content = text if text or isinstance(delta.content, str) else None
                for call in delta.tool_calls or []:
                    if call.function is not None and isinstance(call.function.arguments, str):
                        # Arguments are JSON: an ending that may grow into a code is never the end of the object.
                        call.function.arguments = restorer(choice.index, "tool", call.index, escape=True).push(
                            call.function.arguments
                        )
            last = chunk.model_copy(update={"choices": choices})
            yield last
        # A stream that stops without a finish reason still owes the text held back.
        held = streams.get((0, "text"))
        if last is not None and held is not None and held.held:
            choices = copy.deepcopy(last.choices[:1])
            choices[0].delta.content, choices[0].delta.tool_calls = held.push("", True), None
            yield last.model_copy(update={"choices": choices})

    # ---------- Logs (Langfuse, spend logs): whatever the call type, no original value ----------
    def _masked_log(self, kwargs, result):
        redactor = self._by_call_id.get(str(kwargs.get("litellm_call_id")))
        if redactor is None:
            # MCP, A2A and embedding entries carry no conversation key: show the type of the value only.
            local = Redactor()

            def change(text):
                return re.sub(rf"_[{ALPHABET}]{{{CODE_LENGTH}}}\]", "]", local.mask(text))
        else:
            change = redactor.mask
        masked = dict(kwargs)
        for field in _LOGGED_CONTENT:
            if masked.get(field) is not None:
                masked[field] = _map_strings(masked[field], change)
        params = masked.get("litellm_params")
        if isinstance(params, dict):
            params = dict(params)
            for name in ("metadata", "litellm_metadata"):
                if isinstance(params.get(name), dict) and "mcp_tool_call_metadata" in params[name]:
                    call = _map_strings(params[name]["mcp_tool_call_metadata"], change)
                    params[name] = {**params[name], "mcp_tool_call_metadata": call}
            request = params.get("proxy_server_request")
            if isinstance(request, dict) and request.get("body") is not None:
                params["proxy_server_request"] = {**request, "body": _map_strings(request["body"], change)}
            masked["litellm_params"] = params
        return masked, _map_strings(result, change)

    def logging_hook(self, kwargs, result, call_type):
        try:
            return self._masked_log(kwargs, result)
        except Exception as error:
            print(f"[pii-redaction] log entry withheld ({type(error).__name__})", flush=True)
            return {**kwargs, **{field: None for field in _LOGGED_CONTENT if field in kwargs}}, None

    async def async_logging_hook(self, kwargs, result, call_type):
        return self.logging_hook(kwargs, result, call_type)


handler = PiiRedaction()
