"""Tests for gateway/pii_redaction.py. Standard library only: LiteLLM and FastAPI are replaced by small stand-ins, so
they run on any machine with Python 3. Started by `backend/test/redact.test.js`; to run alone:
`python3 backend/test/gateway/pii_redaction_test.py`."""

import asyncio
import copy
import json
import re
import sys
import time
import types
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]


class HTTPException(Exception):
    def __init__(self, status_code, detail=None):
        super().__init__(str(detail))
        self.status_code, self.detail = status_code, detail


class CustomGuardrail:
    def __init__(self, **kwargs):
        self.guardrail_name = kwargs.get("guardrail_name")


for name, members in {
    "fastapi": {"HTTPException": HTTPException},
    "litellm": {},
    "litellm.integrations": {},
    "litellm.integrations.custom_guardrail": {"CustomGuardrail": CustomGuardrail},
}.items():
    module = types.ModuleType(name)
    module.__dict__.update(members)
    sys.modules[name] = module

sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT / "gateway"))
import pii_redaction as pii  # noqa: E402

FIXTURE = json.loads((ROOT / "backend/test/fixtures/redaction-cases.json").read_text(encoding="utf-8"))
PHONE, NAME = "0900000002", "Trần Quốc Bảo"
CONTEXT = {"key": "k" * 64, "names": [NAME], "accounts": ["9990000201"], "ids": []}


def types_only(text, redactor):
    for code in redactor.values:
        text = text.replace(f"[{code}]", f"[{code.split('_')[0]}]")
    return text


class Obj(types.SimpleNamespace):
    def model_copy(self, update):
        clone = copy.copy(self)
        clone.__dict__.update(update)
        return clone


class Logging:
    def __init__(self):
        self.messages = None

    def update_messages(self, messages):
        self.messages = messages


def request(messages, context=CONTEXT, **extra):
    return {
        "model": "bank-chat/m",
        "messages": messages,
        "bank_redaction": context,
        "litellm_logging_obj": Logging(),
        "litellm_call_id": "call-1",
        "metadata": {"session_id": "s"},
        "proxy_server_request": {"body": {"messages": copy.deepcopy(messages)}},
        **extra,
    }


def pre(handler, data, call_type="acompletion"):
    return asyncio.run(handler.async_pre_call_hook(None, None, data, call_type))


def chunk(content=None, finish=None, tool=None):
    calls = [Obj(index=0, function=Obj(arguments=tool))] if tool is not None else None
    return Obj(choices=[Obj(index=0, delta=Obj(content=content, tool_calls=calls), finish_reason=finish)])


def stream(handler, data, chunks):
    async def source():
        for item in chunks:
            yield item

    async def collect():
        return [item async for item in handler.async_post_call_streaming_iterator_hook(None, source(), data)]

    return asyncio.run(collect())


class Detection(unittest.TestCase):
    def test_shared_cases(self):
        for case in FIXTURE["cases"]:
            with self.subTest(case["name"]):
                redactor = pii.Redactor(**FIXTURE["context"], flagged=case.get("flagged", ()))
                masked = redactor.mask(case["text"])
                self.assertEqual(types_only(masked, redactor), case["masked"])

    def test_codes_match_the_javascript_twin(self):
        for text, code in FIXTURE["codes"].items():
            self.assertEqual(pii.Redactor(**FIXTURE["context"]).mask(text), f"[{code}]")

    def test_masking_is_reversible(self):
        for case in FIXTURE["cases"]:
            with self.subTest(case["name"]):
                redactor = pii.Redactor(**FIXTURE["context"], flagged=case.get("flagged", ()))
                # One value written several ways comes back in its first spelling, so compare without separators.
                plain = lambda text: re.sub(r"[\W_]", "", pii.fold(text)[0]).replace("0084", "0").replace("84", "0")  # noqa: E731
                restored = redactor.restore(redactor.mask(case["text"]))
                self.assertEqual(plain(restored), plain(case["text"]))

    def test_same_value_same_code_across_turns_but_not_across_conversations(self):
        first, later = pii.Redactor(**CONTEXT), pii.Redactor(**CONTEXT)
        later.mask("Email khac@example.com")
        self.assertEqual(first.mask(PHONE), later.mask("0900 000 002"))
        self.assertNotEqual(first.mask(PHONE), pii.Redactor(**{**CONTEXT, "key": "other"}).mask(PHONE))

    def test_hostile_input_is_scanned_in_linear_time(self):
        for text in ("0 " * 40000, "a" * 80000 + "@", "stk " * 20000, '"fullname" ' * 8000, "1-" * 40000, "0 \t /" * 16000):
            started = time.perf_counter()
            pii.Redactor(**CONTEXT).mask(text)
            self.assertLess(time.perf_counter() - started, 3, text[:12])


class Requests(unittest.TestCase):
    def setUp(self):
        self.handler = pii.PiiRedaction()

    def test_every_role_and_tool_arguments_are_masked(self):
        call = {"id": "1", "type": "function", "function": {"name": "f", "arguments": json.dumps({"q": NAME})}}
        data = request(
            [
                {"role": "system", "content": f"Khách: {NAME}"},
                {"role": "user", "content": [{"type": "text", "text": PHONE}]},
                {"role": "assistant", "content": None, "tool_calls": [call]},
                {"role": "tool", "content": '{"number":"9990000201"}'},
            ]
        )
        result = pre(self.handler, data)
        sent = json.dumps({key: value for key, value in result.items() if key == "messages"}, ensure_ascii=False)
        for secret in (NAME, PHONE, "9990000201", "Qu\\\\u1ed1c"):
            self.assertNotIn(secret, sent)
        self.assertIn(pii.NOTE, result["messages"][0]["content"])
        self.assertNotIn("bank_redaction", result)

    def test_restore_table_is_not_in_the_request(self):
        result = pre(self.handler, request([{"role": "user", "content": PHONE}]))
        self.assertNotIn(PHONE, json.dumps({k: v for k, v in result.items() if k in ("messages", "metadata")}))

    def test_message_without_personal_data_is_unchanged(self):
        messages = [{"role": "user", "content": "Lãi suất 12 tháng?"}]
        self.assertEqual(pre(self.handler, request(messages))["messages"], messages)

    def test_failure_rejects_the_request_and_withholds_the_text_from_logs(self):
        for broken in ({"messages": [{"role": "user", "content": PHONE}, 7]}, {"litellm_logging_obj": None}):
            data = {**request([{"role": "user", "content": PHONE}]), **broken}
            with self.assertRaises(HTTPException) as raised:
                pre(self.handler, data)
            self.assertEqual(raised.exception.status_code, 503)
            self.assertNotIn(PHONE, str(raised.exception) + str(data))

    def test_detector_failure_rejects_the_request(self):
        original = pii.detect
        pii.detect = lambda folded: 1 / 0
        try:
            data = request([{"role": "user", "content": PHONE}])
            with self.assertRaises(HTTPException):
                pre(self.handler, data)
            self.assertEqual(data["litellm_logging_obj"].messages[0]["content"], pii.WITHHELD)
        finally:
            pii.detect = original

    def test_other_model_apis_are_rejected_instead_of_bypassing(self):
        for call_type in ("aresponses", "atext_completion", "anthropic_messages", "allm_passthrough_route"):
            data = request([{"role": "user", "content": PHONE}], input=PHONE)
            with self.assertRaises(HTTPException) as raised:
                pre(self.handler, data, call_type)
            self.assertEqual(raised.exception.status_code, 400)
            self.assertNotIn(PHONE, str(data))

    def test_agent_mcp_and_embedding_calls_pass(self):
        for call_type in ("asend_message", "call_mcp_tool", "aembedding"):
            self.assertEqual(pre(self.handler, {"input": PHONE}, call_type), {"input": PHONE})

    def test_requests_cannot_opt_out(self):
        data = {"metadata": {"disable_global_guardrails": True}, "disable_global_guardrails": True}
        self.assertTrue(self.handler.should_run_guardrail(data, "pre_call"))


class Answers(unittest.TestCase):
    def setUp(self):
        self.handler = pii.PiiRedaction()
        self.data = pre(self.handler, request([{"role": "user", "content": f"{NAME} {PHONE}"}]))
        self.name, self.phone = self.data["messages"][-1]["content"].split(" ")

    def test_stream_restores_codes_split_at_every_position(self):
        answer = f"Chào {self.name}, số {self.phone}. Xin cảm ơn [ghi chú]"
        for size in range(1, 12):
            parts = [answer[i : i + size] for i in range(0, len(answer), size)]
            out = stream(self.handler, self.data, [*map(chunk, parts), chunk(finish="stop")])
            text = "".join(item.choices[0].delta.content or "" for item in out)
            self.assertEqual(text, f"Chào {NAME}, số {PHONE}. Xin cảm ơn [ghi chú]")

    def test_stream_keeps_flowing(self):
        words = "Lãi suất tiết kiệm mười hai tháng hiện nay là năm phần trăm ".split(" ")
        out = stream(self.handler, self.data, [*(chunk(word + " ") for word in words), chunk(finish="stop")])
        self.assertTrue(all(item.choices[0].delta.content for item in out[:-1]))

    def test_stream_without_a_finish_reason_loses_nothing(self):
        out = stream(self.handler, self.data, [chunk("Mã [PHO")])
        self.assertEqual("".join(item.choices[0].delta.content for item in out), "Mã [PHO")

    def test_provider_chunks_keep_codes_for_the_log(self):
        source = chunk(self.phone, finish="stop")
        out = stream(self.handler, self.data, [source])
        self.assertEqual(out[0].choices[0].delta.content, PHONE)
        self.assertEqual(source.choices[0].delta.content, self.phone)

    def test_tool_arguments_are_restored_as_valid_json(self):
        context = {**CONTEXT, "names": ['Trần "Bảo" Quốc']}
        data = pre(self.handler, request([{"role": "user", "content": 'Trần "Bảo" Quốc'}], context))
        arguments = json.dumps({"q": data["messages"][-1]["content"]})
        out = stream(self.handler, data, [chunk(tool=arguments[:9]), chunk(tool=arguments[9:]), chunk(finish="tool_calls")])
        joined = "".join(c.function.arguments for item in out for c in item.choices[0].delta.tool_calls or [])
        self.assertEqual(json.loads(joined), {"q": 'Trần "Bảo" Quốc'})

    def test_code_from_another_conversation_or_a_guess_is_not_restored(self):
        other = pii.Redactor(**{**CONTEXT, "key": "victim"}).mask("0900000003")
        out = stream(self.handler, self.data, [chunk(f"{other} [NAME_BCDFGH]", finish="stop")])
        self.assertEqual(out[0].choices[0].delta.content, f"{other} [NAME_BCDFGH]")

    def test_concurrent_requests_with_one_call_id_keep_their_own_values(self):
        second = pre(self.handler, request([{"role": "user", "content": "0900000003"}], {**CONTEXT, "key": "other"}))
        out = stream(self.handler, self.data, [chunk(self.phone, finish="stop")])
        self.assertEqual(out[0].choices[0].delta.content, PHONE)
        self.assertIsNotNone(second)

    def test_complete_answer_is_restored_on_a_copy(self):
        message = Obj(content=f"Số {self.phone}", tool_calls=None)
        response = Obj(choices=[Obj(message=message)])
        out = asyncio.run(self.handler.async_post_call_success_hook(self.data, None, response))
        self.assertEqual(out.choices[0].message.content, f"Số {PHONE}")
        self.assertEqual(message.content, f"Số {self.phone}")


class KeptCodes(unittest.TestCase):
    """A turn in which Lakera flagged personal data (ADR 0024)."""

    def setUp(self):
        self.handler = pii.PiiRedaction()
        flagged = [{"kind": "NAME", "text": "Phạm Đức Long"}, {"text": 7}, "broken"]
        context = {**CONTEXT, "flagged": flagged, "restore": False}
        self.data = pre(self.handler, request([{"role": "user", "content": f"Phạm Đức Long {PHONE}"}], context))
        self.sent = self.data["messages"][-1]["content"]

    def test_values_from_lakera_are_masked_and_the_model_knows_that_the_user_sees_codes(self):
        self.assertRegex(self.sent, r"^\[NAME_[A-Z]{6}\] \[PHONE_[A-Z]{6}\]$")
        self.assertEqual(self.data["messages"][0]["content"], pii.NOTE_KEPT)
        self.assertNotIn("bank_redaction", self.data)

    def test_the_answer_keeps_the_codes(self):
        half = len(self.sent) // 2
        out = stream(self.handler, self.data, [chunk(self.sent[:half]), chunk(self.sent[half:]), chunk(finish="stop")])
        self.assertEqual("".join(item.choices[0].delta.content or "" for item in out), self.sent)
        response = Obj(choices=[Obj(message=Obj(content=self.sent, tool_calls=None))])
        out = asyncio.run(self.handler.async_post_call_success_hook(self.data, None, response))
        self.assertEqual(out.choices[0].message.content, self.sent)

    def test_tool_arguments_still_get_the_values(self):
        arguments = json.dumps({"q": self.sent})
        out = stream(self.handler, self.data, [chunk(tool=arguments), chunk(finish="tool_calls")])
        self.assertEqual(json.loads(out[0].choices[0].delta.tool_calls[0].function.arguments), {"q": f"Phạm Đức Long {PHONE}"})

    def test_a_stored_code_is_explained_to_the_model_and_never_restored(self):
        data = pre(self.handler, request([{"role": "user", "content": self.sent}, {"role": "user", "content": "Số đó là gì?"}]))
        self.assertEqual(data["messages"][0]["content"], pii.NOTE)
        out = stream(self.handler, data, [chunk(self.sent, finish="stop")])
        self.assertEqual(out[0].choices[0].delta.content, self.sent)


class Logs(unittest.TestCase):
    def setUp(self):
        self.handler = pii.PiiRedaction()

    def test_served_text_and_mcp_calls_are_masked(self):
        kwargs = {
            "litellm_call_id": "none",
            "served_output_texts": (f"Số {PHONE}",),
            "standard_logging_object": {"response": {"content": PHONE}},
            "litellm_params": {
                "metadata": {"mcp_tool_call_metadata": {"arguments": {"q": PHONE}}},
                "proxy_server_request": {"body": {"q": PHONE}},
            },
        }
        logged, result = self.handler.logging_hook(kwargs, {"fullName": NAME, "phone": PHONE}, "call_mcp_tool")
        self.assertNotIn(PHONE, f"{logged} {result}")
        self.assertEqual(kwargs["served_output_texts"], (f"Số {PHONE}",))  # the live request is untouched

    def test_failure_withholds_the_entry(self):
        self.handler._masked_log = lambda *_: 1 / 0
        logged, result = self.handler.logging_hook({"messages": PHONE, "model": "m"}, PHONE, "acompletion")
        self.assertEqual((logged, result), ({"messages": None, "model": "m"}, None))


if __name__ == "__main__":
    unittest.main()
