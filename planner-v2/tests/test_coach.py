from datetime import date

import pytest


@pytest.mark.asyncio
async def test_notify_owner_sends(monkeypatch):
    sent = {}

    class FakeSession:
        async def close(self):
            sent["closed"] = True

    class FakeBot:
        session = FakeSession()

        def __init__(self, token):
            sent["token"] = token

        async def send_message(self, chat_id, text, reply_markup=None):
            sent["chat_id"] = chat_id
            sent["text"] = text
            sent["reply_markup"] = reply_markup

    import planner.bot.utils as u
    monkeypatch.setattr(u, "Bot", FakeBot)
    await u.notify_owner("привет")
    assert sent["text"] == "привет"
    assert sent["chat_id"] == 555
    assert sent["reply_markup"] is None


@pytest.mark.asyncio
async def test_send_letter_plain_text(monkeypatch):
    from planner.services import coach

    pushed = {}

    async def fake_push(text):
        pushed["text"] = text

    monkeypatch.setattr(coach, "notify_owner", fake_push)
    await coach.send_letter(date(2026, 10, 19), "## Итог\n**Присед** +5 кг")
    assert pushed["text"] == "Разбор тренировки 2026-10-19:\nИтог\nПрисед +5 кг"


def test_server_does_not_call_ai():
    """Веса считает код, письмо пишет AURA на Mac (решение 18.10): серверного вызова ИИ нет."""
    from planner.services import coach

    assert not hasattr(coach, "call_llm") and not hasattr(coach, "analyze_session")
    ctx = coach.letter_context()
    assert set(ctx) == {"program", "health", "rules"}
    assert "не меняй" in ctx["rules"] and "врач" in ctx["health"]
