"""Питание с фото и разбором AURA (18.10, решения/2026-10-18-питание-фото-aura.md).

Снимок ждёт AURA и в итог не входит, ставится «вместо» планового приёма по времени (±90 мин)
или «сверх плана», граммы пересчитывают вклад продукта, «Записать вручную», очередь для Mac,
удаление вместе с файлом."""

from __future__ import annotations

import pytest
import pytest_asyncio
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import async_sessionmaker

from planner.api.app import create_app
from planner.api.deps import get_db
from planner.config import get_settings
from tests.test_auth_initdata import make_init_data

HDR = {"X-Telegram-Init-Data": make_init_data()}
DAY = "2026-10-19"  # понедельник; Прага — UTC+2 (летнее время до 25.10)
JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 64
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
HEIC = b"\x00\x00\x00\x18ftypheic" + b"\x00" * 64
PLAN = [  # идеальный день 18.10 (сид planner-seed.py), времена — ориентиры приёмов
    ("08:30", "Завтрак · Овсянка с бананом — 5 мин", 650, 30),
    ("12:30", "Обед · Паста с тунцом — 15 мин", 800, 45),
    ("16:00", "Перекус · Творог с мёдом", 400, 30),
    ("19:30", "Ужин · Курица с рисом — 20 мин", 750, 50),
]


@pytest_asyncio.fixture
async def ctx(db_engine, tmp_path):
    app = create_app()
    maker = async_sessionmaker(db_engine, expire_on_commit=False)

    async def _db():
        async with maker() as s:
            yield s

    conf = get_settings().model_copy(update={"media_dir": str(tmp_path)})
    app.dependency_overrides[get_db] = _db
    app.dependency_overrides[get_settings] = lambda: conf
    c = TestClient(app)
    pid = c.post("/api/projects", json={"name": "Набор массы"}, headers=HDR).json()["id"]
    c.put(
        f"/api/projects/{pid}/nutrition/target",
        json={"kcal": 2000, "protein": 100, "fat": 70, "carb": 250},
        headers=HDR,
    )
    plan = {}
    for t, name, kcal, p in PLAN:
        r = c.post(
            f"/api/projects/{pid}/nutrition/day/{DAY}/meals",
            json={"name": name, "time": t, "kcal": kcal, "protein": p, "status": "planned"},
            headers=HDR,
        )
        assert r.status_code == 201, r.text
        plan[t] = r.json()["id"]
    return c, pid, plan, tmp_path


def _day(c, pid):
    r = c.get(f"/api/projects/{pid}/nutrition/day/{DAY}", headers=HDR)
    assert r.status_code == 200, r.text
    return r.json()


def _photo(c, pid, at="2026-10-19T10:40:00Z", content=JPEG, plan_id=None):
    data = {"taken_at": at}
    if plan_id is not None:
        data["plan_id"] = str(plan_id)
    return c.post(
        f"/api/projects/{pid}/nutrition/day/{DAY}/photo",
        files={"file": ("food.jpg", content, "image/jpeg")},
        data=data,
        headers=HDR,
    )


def _seen(c, mid, items=None, name="Паста с тунцом"):
    items = (
        items
        if items is not None
        else [
            {"n": "Паста варёная", "g": 300, "kcal": 470, "p": 17, "f": 3, "c": 88},
            {"n": "Тунец", "g": 100, "kcal": 130, "p": 28, "f": 1, "c": 0},
        ]
    )
    return c.post(
        f"/api/meals/{mid}/seen", json={"name": name, "items": items, "by": "haiku"}, headers=HDR
    )


def test_plan_rows_have_slot_and_dish(ctx):
    c, pid, _, _ = ctx
    d = _day(c, pid)
    lunch = next(m for m in d["meals"] if m["time"] == "12:30")
    assert (lunch["slot"], lunch["dish"], lunch["source"]) == ("Обед", "Паста с тунцом", "plan")
    assert d["totals"] == {"kcal": 0, "protein": 0, "fat": 0, "carb": 0} and d["in_norm"] is False


def test_photo_waits_ties_by_time_and_stays_out_of_totals(ctx):
    c, pid, plan, media = ctx
    r = _photo(c, pid)  # 10:40 UTC = 12:40 по Праге → обед 12:30 (10 мин)
    assert r.status_code == 201, r.text
    m = r.json()
    assert (m["status"], m["source"], m["time"], m["plan_id"], m["extra"]) == (
        "waiting",
        "photo",
        "12:40",
        plan["12:30"],
        False,
    )
    assert m["has_photo"] is True and len(list((media / "food").iterdir())) == 1
    d = _day(c, pid)
    lunch = next(x for x in d["meals"] if x["id"] == plan["12:30"])
    assert lunch["closed"] is True
    assert d["totals"]["kcal"] == 0  # ждущее фото и закрытое плановое место в итог не входят


def test_photo_outside_window_is_extra(ctx):
    c, pid, _, _ = ctx
    m = _photo(
        c, pid, at="2026-10-19T08:30:00Z"
    ).json()  # 10:30 по Праге: завтрак −120, обед +120 мин
    assert m["plan_id"] is None and m["extra"] is True
    assert not any(x["closed"] for x in _day(c, pid)["meals"])


def test_second_photo_skips_closed_place(ctx):
    c, pid, plan, _ = ctx
    _photo(c, pid, at="2026-10-19T10:40:00Z")
    m2 = _photo(
        c, pid, at="2026-10-19T11:20:00Z"
    ).json()  # 13:20: обед уже закрыт, перекус 16:00 — 160 мин
    assert m2["plan_id"] is None and m2["extra"] is True
    m3 = _photo(c, pid, at="2026-10-19T12:45:00Z").json()  # 14:45 → перекус 16:00 (75 мин)
    assert m3["plan_id"] == plan["16:00"]


def test_place_camera_ties_directly(ctx):
    c, pid, plan, _ = ctx
    m = _photo(
        c, pid, at="2026-10-19T06:00:00Z", plan_id=plan["19:30"]
    ).json()  # 08:00, но снято с «Ужина»
    assert m["plan_id"] == plan["19:30"] and m["extra"] is False
    assert _photo(c, pid, plan_id=999_999).status_code == 422


@pytest.mark.parametrize("content,code", [(HEIC, 415), (b"not an image", 415), (PNG, 201)])
def test_photo_types(ctx, content, code):
    c, pid, _, _ = ctx
    assert _photo(c, pid, content=content).status_code == code


def test_photo_too_large(ctx):
    c, pid, _, _ = ctx
    assert _photo(c, pid, content=JPEG + b"\x00" * (10 * 1024 * 1024)).status_code == 413


def test_queue_seen_then_conflict(ctx):
    c, pid, _, _ = ctx
    mid = _photo(c, pid).json()["id"]
    q = c.get("/api/nutrition/queue", headers=HDR).json()
    assert [x["id"] for x in q] == [mid]
    assert q[0]["plan"]["slot"] == "Обед" and q[0]["plan"]["kcal"] == 800
    assert c.get(f"/api/meals/{mid}/photo", headers=HDR).content == JPEG
    r = _seen(c, mid)
    assert r.status_code == 200, r.text
    m = r.json()
    assert (m["status"], m["checked"], m["seen_by"], m["kcal"], m["protein"]) == (
        "done",
        False,
        "haiku",
        600,
        45,
    )
    assert m["items"][0]["b"] == [300, 470, 17, 3, 88]
    assert c.get("/api/nutrition/queue", headers=HDR).json() == []
    assert _day(c, pid)["totals"]["kcal"] == 600
    assert _seen(c, mid).status_code == 409  # повтор с Mac — отбрасывается, записанное не меняется


def test_seen_validates(ctx):
    c, pid, _, _ = ctx
    mid = _photo(c, pid).json()["id"]
    assert _seen(c, mid, items=[]).status_code == 422
    assert _seen(c, mid, items=[{"n": "x", "g": 99999, "kcal": 1}]).status_code == 422
    assert _seen(c, 999_999).status_code == 404


def test_grams_recount_proportionally(ctx):
    c, pid, _, _ = ctx
    mid = _photo(c, pid).json()["id"]
    _seen(c, mid)
    r = c.patch(
        f"/api/meals/{mid}/grams",
        json={
            "items": [{"n": "Паста варёная", "g": 150}, {"n": "Тунец", "g": 100}],
            "checked": True,
        },
        headers=HDR,
    )
    assert r.status_code == 200, r.text
    m = r.json()
    assert (
        m["items"][0]["kcal"] == 235
        and m["items"][0]["g"] == 150
        and m["kcal"] == 365
        and m["checked"] is True
    )
    # снова 300 г — ровно разбор AURA (база не плывёт от округлений)
    m = c.patch(
        f"/api/meals/{mid}/grams",
        json={"items": [{"n": "Паста варёная", "g": 300}, {"n": "Тунец", "g": 100}]},
        headers=HDR,
    ).json()
    assert m["kcal"] == 600
    assert (
        c.patch(
            f"/api/meals/{mid}/grams", json={"items": [{"n": "Тунец", "g": 1}]}, headers=HDR
        ).status_code
        == 422
    )


def test_grams_need_aura_breakdown(ctx):
    c, pid, _, _ = ctx
    mid = _photo(c, pid).json()["id"]  # ещё ждёт AURA
    assert c.patch(f"/api/meals/{mid}/grams", json={"items": []}, headers=HDR).status_code == 409


def test_tie_toggle(ctx):
    c, pid, plan, _ = ctx
    mid = _photo(c, pid).json()["id"]
    m = c.patch(f"/api/meals/{mid}/tie", json={"extra": True}, headers=HDR).json()
    assert m["extra"] is True and m["plan_id"] == plan["12:30"]  # кандидат помнится
    lunch = next(x for x in _day(c, pid)["meals"] if x["id"] == plan["12:30"])
    assert lunch["closed"] is False
    m = c.patch(f"/api/meals/{mid}/tie", json={"extra": False}, headers=HDR).json()
    assert m["extra"] is False
    assert next(x for x in _day(c, pid)["meals"] if x["id"] == plan["12:30"])["closed"] is True


def test_tie_back_finds_candidate_or_conflicts(ctx):
    c, pid, plan, _ = ctx
    far = _photo(c, pid, at="2026-10-19T08:30:00Z").json()["id"]  # 10:30 — вне окна
    assert c.patch(f"/api/meals/{far}/tie", json={"extra": False}, headers=HDR).status_code == 409
    near = _photo(c, pid, at="2026-10-19T17:00:00Z", plan_id=None).json()  # 19:00 → ужин
    assert near["plan_id"] == plan["19:30"]
    c.patch(f"/api/meals/{near['id']}/tie", json={"extra": True}, headers=HDR)
    assert (
        c.patch(f"/api/meals/{near['id']}/tie", json={"extra": False}, headers=HDR).json()["extra"]
        is False
    )


def test_manual_as_plan_and_numbers(ctx):
    c, pid, _, _ = ctx
    mid = _photo(c, pid).json()["id"]
    r = c.post(f"/api/meals/{mid}/manual", json={"as_plan": True}, headers=HDR)
    assert r.status_code == 200, r.text
    m = r.json()
    assert (m["status"], m["kcal"], m["protein"], m["name"], m["checked"]) == (
        "done",
        800,
        45,
        "Паста с тунцом",
        True,
    )
    assert _seen(c, mid).status_code == 409  # разбор AURA позже не перезапишет
    far = _photo(c, pid, at="2026-10-19T08:30:00Z").json()["id"]
    assert (
        c.post(f"/api/meals/{far}/manual", json={"as_plan": True}, headers=HDR).status_code == 409
    )
    m = c.post(
        f"/api/meals/{far}/manual",
        json={"kcal": 300, "protein": 20, "name": "Батончик"},
        headers=HDR,
    ).json()
    assert (m["kcal"], m["name"]) == (300, "Батончик")
    assert _day(c, pid)["totals"]["kcal"] == 1100


def test_delete_photo_removes_file_and_reopens_place(ctx):
    c, pid, plan, media = ctx
    mid = _photo(c, pid).json()["id"]
    assert c.delete(f"/api/meals/{mid}", headers=HDR).status_code == 204
    assert list((media / "food").iterdir()) == []
    assert next(x for x in _day(c, pid)["meals"] if x["id"] == plan["12:30"])["closed"] is False
    assert c.delete(f"/api/meals/{mid}", headers=HDR).status_code == 404
    assert c.get(f"/api/meals/{mid}/photo", headers=HDR).status_code == 404


def test_delete_plan_place_unlinks_photo(ctx):
    c, pid, plan, _ = ctx
    mid = _photo(c, pid).json()["id"]
    assert c.delete(f"/api/meals/{plan['12:30']}", headers=HDR).status_code == 204
    m = next(x for x in _day(c, pid)["meals"] if x["id"] == mid)
    assert m["plan_id"] is None


def test_day_in_norm(ctx):
    c, pid, _, _ = ctx
    mid = _photo(c, pid).json()["id"]
    _seen(c, mid, items=[{"n": "Всё за день", "g": 2000, "kcal": 1900, "p": 95, "f": 60, "c": 230}])
    assert _day(c, pid)["in_norm"] is True  # 95 % ккал, 95 % белка
    c.post(
        f"/api/projects/{pid}/nutrition/day/{DAY}/meals",
        json={"name": "Торт", "kcal": 500},
        headers=HDR,
    )
    assert _day(c, pid)["in_norm"] is True  # 120 % ккал — на массе перебор не провал
    low = _photo(c, pid, at="2026-10-19T17:30:00Z").json()["id"]
    c.delete(f"/api/meals/{mid}", headers=HDR)
    _seen(c, low, items=[{"n": "Ужин", "g": 500, "kcal": 1400, "p": 60, "f": 40, "c": 150}])
    assert _day(c, pid)["in_norm"] is False  # ккал 95 %, белок 60 %


def test_week_counts_closed_place_once(ctx):
    c, pid, _, _ = ctx
    mid = _photo(c, pid).json()["id"]
    _seen(c, mid)
    w = c.get(f"/api/projects/{pid}/nutrition/week/{DAY}", headers=HDR).json()
    assert (w[0]["total"], w[0]["done"], w[0]["kcal"]) == (
        4,
        1,
        600,
    )  # 3 плановых места + снимок вместо обеда


def test_photo_requires_owner(ctx):
    c, pid, _, _ = ctx
    r = c.post(
        f"/api/projects/{pid}/nutrition/day/{DAY}/photo",
        files={"file": ("f.jpg", JPEG, "image/jpeg")},
    )
    assert r.status_code in (401, 403)
    assert c.get("/api/nutrition/queue").status_code in (401, 403)


def test_old_v1_items_still_read(ctx):
    c, pid, _, _ = ctx
    r = c.post(
        f"/api/projects/{pid}/nutrition/day/{DAY}/meals",
        json={
            "name": "Старый приём",
            "kcal": 300,
            "items": [{"n": "Хлеб", "q": "2 ломтя", "k": 160}],
        },
        headers=HDR,
    )
    assert r.status_code == 201 and r.json()["source"] == "manual"
    mid = r.json()["id"]
    assert (
        c.patch(
            f"/api/meals/{mid}/grams", json={"items": [{"n": "Хлеб", "g": 50}]}, headers=HDR
        ).status_code
        == 409
    )
