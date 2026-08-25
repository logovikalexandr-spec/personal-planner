import pytest

from planner.bot.handlers import capture
from planner.bot.handlers.capture import classify_text


def test_classify_url():
    assert classify_text("https://habr.com/x") == "link"
    assert classify_text("смотри тут http://a.b/c круто") == "link"


def test_classify_plain_text():
    assert classify_text("купить молоко") == "text"


@pytest.mark.asyncio
async def test_capture_marks_telegram_as_source(monkeypatch):
    seen: dict = {}

    class FakeSession:
        async def commit(self):
            seen["committed"] = True

    async def fake_sessions():
        yield FakeSession()

    async def fake_capture(_session, **fields):
        seen.update(fields)

    class FakeMessage:
        async def answer(self, text):
            seen["answer"] = text

    monkeypatch.setattr(capture, "get_session", fake_sessions)
    monkeypatch.setattr(capture.inbox_svc, "capture", fake_capture)

    await capture._capture_and_ack(FakeMessage(), kind="text", raw="мысль")

    assert seen["source"] == "telegram"
    assert seen["committed"] is True
