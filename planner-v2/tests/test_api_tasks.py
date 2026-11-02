from datetime import datetime

import pytest
import pytest_asyncio
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import async_sessionmaker

from planner.api.app import create_app
from planner.api.deps import get_db
from planner.api.schemas import ReminderIn
from planner.db.models import Project
from tests.test_auth_initdata import make_init_data

HDR = {"X-Telegram-Init-Data": make_init_data()}


@pytest_asyncio.fixture
async def client(db_engine, db_session):
    inbox = Project(name="Inbox", slug="inbox", is_inbox=True)
    db_session.add(inbox)
    await db_session.commit()
    app = create_app()

    maker = async_sessionmaker(db_engine, expire_on_commit=False)

    async def _override():
        async with maker() as s:
            yield s

    app.dependency_overrides[get_db] = _override
    return TestClient(app)


def test_create_and_list_task(client):
    r = client.post("/api/tasks", json={"title": "купить молоко"}, headers=HDR)
    assert r.status_code == 201, r.text
    tid = r.json()["id"]
    lst = client.get("/api/tasks?scope=all", headers=HDR)
    assert lst.status_code == 200
    assert all(t["id"] != tid for t in lst.json())
    inbox = client.get("/api/tasks?scope=inbox", headers=HDR)
    assert inbox.status_code == 200
    assert any(t["id"] == tid for t in inbox.json())


def test_inbox_origin_survives_priority_and_project_until_date(client):
    created = client.post(
        "/api/tasks", json={"title": "разобрать входящее"}, headers=HDR
    )
    assert created.status_code == 201, created.text
    task_id = created.json()["id"]

    project = client.post(
        "/api/projects", json={"name": "Работа", "slug": "work-inbox-origin"}, headers=HDR
    )
    assert project.status_code == 201, project.text

    priority = client.patch(
        f"/api/tasks/{task_id}", json={"priority": "high"}, headers=HDR
    )
    assert priority.status_code == 200, priority.text
    moved = client.patch(
        f"/api/tasks/{task_id}",
        json={"project_id": project.json()["id"]},
        headers=HDR,
    )
    assert moved.status_code == 200, moved.text

    inbox_ids = {
        task["id"] for task in client.get("/api/tasks?scope=inbox", headers=HDR).json()
    }
    all_ids = {
        task["id"] for task in client.get("/api/tasks?scope=all", headers=HDR).json()
    }
    counts = client.get("/api/counts", headers=HDR).json()
    assert task_id in inbox_ids
    assert task_id not in all_ids
    assert counts["inbox"] == 1
    assert counts["all"] == 0

    dated = client.patch(
        f"/api/tasks/{task_id}", json={"due_date": "2026-08-05"}, headers=HDR
    )
    assert dated.status_code == 200, dated.text
    assert dated.json()["task"]["project_id"] == project.json()["id"]
    assert task_id not in {
        task["id"] for task in client.get("/api/tasks?scope=inbox", headers=HDR).json()
    }
    assert task_id in {
        task["id"] for task in client.get("/api/tasks?scope=all", headers=HDR).json()
    }

    undated = client.patch(
        f"/api/tasks/{task_id}", json={"due_date": None}, headers=HDR
    )
    assert undated.status_code == 200, undated.text
    assert task_id in {
        task["id"] for task in client.get("/api/tasks?scope=inbox", headers=HDR).json()
    }
    assert task_id not in {
        task["id"] for task in client.get("/api/tasks?scope=all", headers=HDR).json()
    }


def test_assigning_date_unparks_internal_inbox_project_and_date_removal_restores_inbox(
    client,
):
    created = client.post(
        "/api/tasks", json={"title": "запланировать без проекта"}, headers=HDR
    )
    assert created.status_code == 201, created.text
    task_id = created.json()["id"]

    dated = client.patch(
        f"/api/tasks/{task_id}", json={"due_date": "2026-08-06"}, headers=HDR
    )
    assert dated.status_code == 200, dated.text
    assert dated.json()["task"]["project_id"] is None
    assert task_id not in {
        task["id"] for task in client.get("/api/tasks?scope=inbox", headers=HDR).json()
    }
    assert task_id in {
        task["id"] for task in client.get("/api/tasks?scope=all", headers=HDR).json()
    }

    cleared = client.patch(
        f"/api/tasks/{task_id}", json={"due_date": None}, headers=HDR
    )
    assert cleared.status_code == 200, cleared.text
    assert task_id in {
        task["id"] for task in client.get("/api/tasks?scope=inbox", headers=HDR).json()
    }
    assert task_id not in {
        task["id"] for task in client.get("/api/tasks?scope=all", headers=HDR).json()
    }


def test_task_out_exposes_created_at_for_chronological_inbox_merge(client):
    created = client.post(
        "/api/tasks", json={"title": "входящая с датой"}, headers=HDR
    )
    assert created.status_code == 201, created.text
    created_at = created.json()["created_at"]
    assert datetime.fromisoformat(created_at)

    listed = client.get("/api/tasks?scope=inbox", headers=HDR)
    assert listed.status_code == 200, listed.text
    item = next(task for task in listed.json() if task["id"] == created.json()["id"])
    assert item["created_at"] == created_at


def test_archive_inbox_task_removes_from_active_feed_but_preserves_record(client):
    created = client.post(
        "/api/tasks", json={"title": "архивируемая входящая"}, headers=HDR
    )
    assert created.status_code == 201, created.text
    task_id = created.json()["id"]

    archived = client.patch(
        f"/api/tasks/{task_id}", json={"status": "archived"}, headers=HDR
    )
    assert archived.status_code == 200, archived.text
    assert archived.json()["task"]["status"] == "archived"

    active_ids = {
        task["id"]
        for task in client.get("/api/tasks?scope=inbox", headers=HDR).json()
    }
    assert task_id not in active_ids

    preserved = client.get(f"/api/tasks/{task_id}", headers=HDR)
    assert preserved.status_code == 200, preserved.text
    assert preserved.json()["id"] == task_id
    assert preserved.json()["title"] == "архивируемая входящая"
    assert preserved.json()["status"] == "archived"


def test_task_requires_auth(client):
    assert client.get("/api/tasks").status_code == 401


def test_delete_task(client):
    tid = client.post("/api/tasks", json={"title": "удалить меня"}, headers=HDR).json()["id"]
    r = client.delete(f"/api/tasks/{tid}", headers=HDR)
    assert r.status_code == 204, r.text
    lst = client.get("/api/tasks?scope=all", headers=HDR).json()
    assert all(t["id"] != tid for t in lst)
    assert client.delete(f"/api/tasks/{tid}", headers=HDR).status_code == 404


def test_delete_task_with_subtask(client):
    parent = client.post("/api/tasks", json={"title": "родитель"}, headers=HDR).json()["id"]
    child = client.post("/api/tasks", json={"title": "сабтаск"}, headers=HDR).json()["id"]
    response = client.patch(
        f"/api/tasks/{child}", json={"parent_task_id": parent}, headers=HDR
    )
    assert response.status_code == 200
    assert client.delete(f"/api/tasks/{parent}", headers=HDR).status_code == 204
    ids = {t["id"] for t in client.get("/api/tasks?scope=all", headers=HDR).json()}
    assert parent not in ids and child not in ids


def test_create_timed_task_with_end_time(client):
    r = client.post(
        "/api/tasks",
        json={
            "title": "Зал",
            "due_date": "2026-05-29",
            "due_time": "08:00:00",
            "end_time": "09:30:00",
        },
        headers=HDR,
    )
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["due_time"] == "08:00:00"
    assert body["end_time"] == "09:30:00"


def test_create_multiday_task_with_end_date(client):
    r = client.post(
        "/api/tasks",
        json={"title": "Поездка", "due_date": "2026-06-14", "end_date": "2026-06-17"},
        headers=HDR,
    )
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["due_date"] == "2026-06-14"
    assert body["end_date"] == "2026-06-17"


def test_end_date_defaults_null(client):
    body = client.post(
        "/api/tasks", json={"title": "обычная", "due_date": "2026-06-14"}, headers=HDR
    ).json()
    assert body["end_date"] is None


def test_patch_task_end_date(client):
    tid = client.post(
        "/api/tasks", json={"title": "x", "due_date": "2026-06-14"}, headers=HDR
    ).json()["id"]
    r = client.patch(f"/api/tasks/{tid}", json={"end_date": "2026-06-20"}, headers=HDR)
    assert r.status_code == 200, r.text
    assert r.json()["task"]["end_date"] == "2026-06-20"


def test_list_on_date_filters_by_day(client):
    client.post("/api/tasks", json={"title": "today", "due_date": "2026-05-29"}, headers=HDR)
    client.post("/api/tasks", json={"title": "other", "due_date": "2026-06-01"}, headers=HDR)
    r = client.get("/api/tasks?on_date=2026-05-29", headers=HDR)
    assert r.status_code == 200, r.text
    titles = {t["title"] for t in r.json()}
    assert "today" in titles
    assert "other" not in titles


def test_patch_task_time(client):
    tid = client.post(
        "/api/tasks", json={"title": "x", "due_date": "2026-05-29"}, headers=HDR
    ).json()["id"]
    r = client.patch(
        f"/api/tasks/{tid}",
        json={"due_time": "10:00:00", "end_time": "11:00:00"},
        headers=HDR,
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["task"]["due_time"] == "10:00:00"
    assert body["task"]["end_time"] == "11:00:00"
    assert body["next_task"] is None


def test_create_task_full_fields(client):
    r = client.post(
        "/api/tasks",
        json={
            "title": "Глубокая задача",
            "description": "детали",
            "recurrence": "daily",
            "priority": "high",
        },
        headers=HDR,
    )
    assert r.status_code == 201, r.text
    b = r.json()
    assert b["description"] == "детали"
    assert b["recurrence"] == "daily"
    assert b["priority"] == "high"


def test_relative_rule_accepts_zero_offset():
    assert ReminderIn(kind="relative", offset_minutes=0).offset_minutes == 0


@pytest.mark.parametrize(
    "payload",
    [
        {"kind": "relative", "at_time": "09:00:00"},
        {"kind": "relative", "offset_minutes": -1},
        {"kind": "absolute", "offset_minutes": 30},
        {"kind": "absolute"},
        {"kind": "other", "offset_minutes": 5},
    ],
)
def test_invalid_rule_shapes_are_rejected(payload):
    with pytest.raises(ValidationError):
        ReminderIn(**payload)


def test_create_task_persists_reminders_atomically(client):
    response = client.post(
        "/api/tasks",
        headers=HDR,
        json={
            "title": "Встреча",
            "due_date": "2026-07-28",
            "due_time": "18:00:00",
            "reminders": [{"kind": "relative", "offset_minutes": 30}],
        },
    )
    assert response.status_code == 201, response.text
    assert response.json()["has_reminders"] is True


def test_create_task_rejects_reminder_without_required_schedule(client):
    response = client.post(
        "/api/tasks",
        headers=HDR,
        json={
            "title": "Встреча",
            "due_date": "2026-07-28",
            "reminders": [{"kind": "relative", "offset_minutes": 30}],
        },
    )
    assert response.status_code == 422
    tasks = client.get("/api/tasks?scope=all", headers=HDR).json()
    assert all(task["title"] != "Встреча" for task in tasks)


def test_tag_create_list_and_attach(client):
    t1 = client.post("/api/tags", json={"name": "важное", "color": "#E5564B"}, headers=HDR)
    assert t1.status_code == 201, t1.text
    tag_id = t1.json()["id"]
    # idempotent by name
    again = client.post("/api/tags", json={"name": "важное"}, headers=HDR)
    assert again.json()["id"] == tag_id
    lst = client.get("/api/tags", headers=HDR)
    assert any(t["name"] == "важное" for t in lst.json())
    # attach to a task
    task = client.post("/api/tasks", json={"title": "с тегом", "tag_ids": [tag_id]}, headers=HDR)
    assert task.status_code == 201, task.text
    assert [t["id"] for t in task.json()["tags"]] == [tag_id]


def test_tags_require_auth(client):
    assert client.get("/api/tags").status_code == 401


def test_subtasks_via_parent(client):
    parent = client.post("/api/tasks", json={"title": "родитель"}, headers=HDR).json()
    client.post("/api/tasks", json={"title": "шаг 1", "parent_task_id": parent["id"]}, headers=HDR)
    client.post("/api/tasks", json={"title": "шаг 2", "parent_task_id": parent["id"]}, headers=HDR)
    r = client.get(f"/api/tasks?parent_task_id={parent['id']}", headers=HDR)
    assert r.status_code == 200, r.text
    titles = {t["title"] for t in r.json()}
    assert titles == {"шаг 1", "шаг 2"}


def test_density_endpoint(client):
    from datetime import date, timedelta
    today = date.today()
    heavy = (today + timedelta(days=1)).isoformat()
    for i in range(5):
        client.post("/api/tasks", json={"title": f"h{i}", "due_date": heavy}, headers=HDR)
    frm = today.isoformat()
    to = (today + timedelta(days=10)).isoformat()
    r = client.get(f"/api/tasks/density?from={frm}&to={to}", headers=HDR)
    assert r.status_code == 200, r.text
    assert r.json().get(heavy) == "r"


def test_density_requires_auth(client):
    from datetime import date
    t = date.today().isoformat()
    assert client.get(f"/api/tasks/density?from={t}&to={t}").status_code == 401


def test_status_and_priority_only_known_values(client):
    """12.10 (аудит ALEX F042): задача #152 со статусом «open» и 16 задач с важностью «med» были записаны мимо
    списка значений — #152 пропала со всех экранов (они берут только todo|in_progress). API принимает только
    известные значения; правильные проходят как раньше."""
    for bad in ({"title": "x", "priority": "med"}, {"title": "x", "priority": "urgent"}):
        assert client.post("/api/tasks", json=bad, headers=HDR).status_code == 422
    tid = client.post("/api/tasks", json={"title": "x", "priority": "medium"}, headers=HDR).json()["id"]
    for bad in ({"status": "open"}, {"status": "closed"}, {"priority": "med"}):
        assert client.patch(f"/api/tasks/{tid}", json=bad, headers=HDR).status_code == 422
    for ok in ({"status": "in_progress"}, {"priority": "high"}, {"status": "todo", "priority": "none"}):
        assert client.patch(f"/api/tasks/{tid}", json=ok, headers=HDR).status_code == 200


@pytest.mark.asyncio
async def test_database_rejects_unknown_status_and_priority(db_session):
    """Запись мимо API (сессии писали прямо в базу) — ограничение в самой базе."""
    from sqlalchemy.exc import IntegrityError

    from planner.db.models import Task
    for fields in ({"status": "open"}, {"priority": "med"}):
        db_session.add(Task(title="x", **fields))
        with pytest.raises(IntegrityError):
            await db_session.commit()
        await db_session.rollback()


# Владелец 02.11.2026: «минимально хотя бы за 10 минут до начала этой задачи предупредить и во
# время начала задачи тоже» — задача со временем без напоминаний получает оба, откуда бы ни пришла.
def _offsets(client, task_id):
    detail = client.get(f"/api/tasks/{task_id}", headers=HDR).json()
    return sorted(r["offset_minutes"] for r in detail["reminders"])


def test_timed_task_gets_10_and_0_minute_reminders_by_default(client):
    r = client.post(
        "/api/tasks",
        headers=HDR,
        json={"title": "Звонок", "due_date": "2099-07-28", "due_time": "18:00:00", "reminders": []},
    )
    assert r.status_code == 201, r.text
    assert r.json()["has_reminders"] is True
    assert _offsets(client, r.json()["id"]) == [0, 10]


def test_defaults_skip_untimed_past_and_explicit(client):
    untimed = client.post(
        "/api/tasks", headers=HDR, json={"title": "День", "due_date": "2099-07-28"}
    ).json()
    past = client.post(
        "/api/tasks",
        headers=HDR,
        json={"title": "Было", "due_date": "2020-01-01", "due_time": "10:00:00"},
    ).json()
    explicit = client.post(
        "/api/tasks",
        headers=HDR,
        json={"title": "Своё", "due_date": "2099-07-28", "due_time": "18:00:00",
              "reminders": [{"kind": "relative", "offset_minutes": 30}]},
    ).json()
    assert _offsets(client, untimed["id"]) == []
    assert _offsets(client, past["id"]) == []
    assert _offsets(client, explicit["id"]) == [30]


def test_removed_reminders_stay_removed_until_time_moves(client):
    tid = client.post(
        "/api/tasks",
        headers=HDR,
        json={"title": "Встреча", "due_date": "2099-07-28", "due_time": "18:00:00"},
    ).json()["id"]
    # сняты в карточке, время то же — его выбор
    same = client.patch(
        f"/api/tasks/{tid}", headers=HDR,
        json={"due_date": "2099-07-28", "due_time": "18:00:00", "reminders": []},
    )
    assert same.status_code == 200, same.text
    assert _offsets(client, tid) == []
    renamed = client.patch(f"/api/tasks/{tid}", headers=HDR, json={"title": "Встреча 2"})
    assert renamed.status_code == 200
    assert _offsets(client, tid) == []
    # перенесли — снова оба
    moved = client.patch(f"/api/tasks/{tid}", headers=HDR, json={"due_time": "19:00:00"})
    assert moved.status_code == 200, moved.text
    assert _offsets(client, tid) == [0, 10]


def test_time_added_later_gets_defaults_and_cleared_time_drops_relative(client):
    tid = client.post(
        "/api/tasks", headers=HDR, json={"title": "Позже", "due_date": "2099-07-28"}
    ).json()["id"]
    timed = client.patch(f"/api/tasks/{tid}", headers=HDR, json={"due_time": "09:30:00"})
    assert timed.status_code == 200
    assert _offsets(client, tid) == [0, 10]
    # время сняли без списка напоминаний (лента, AURA) — не 422, «за N минут» уходят
    cleared = client.patch(f"/api/tasks/{tid}", headers=HDR, json={"due_time": None})
    assert cleared.status_code == 200, cleared.text
    assert _offsets(client, tid) == []
