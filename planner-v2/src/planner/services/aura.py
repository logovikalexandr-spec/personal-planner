"""Mac на связи: когда AURA последний раз забирала очередь (фото еды, письма тренера).

Mac ходит за очередью каждые 4 минуты (runtime alex/fitness_aura.py). По этому времени экран
отличает «AURA разбирает фото» от «Mac сейчас выключен». Хранится в памяти процесса
(uvicorn — один процесс): после перезапуска пусто до следующего прихода Mac (до 5 минут).
"""
from __future__ import annotations

from datetime import UTC, datetime

_last: datetime | None = None


def ping() -> None:
    global _last
    _last = datetime.now(UTC)


def last() -> datetime | None:
    return _last
