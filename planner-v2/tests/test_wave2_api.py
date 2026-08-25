from datetime import UTC, date, datetime, timedelta

import pytest_asyncio
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import async_sessionmaker

from planner.api.app import create_app
from planner.api.deps import get_db
from planner.db.models import Project, Task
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


def _new_task(client, **body):
    body.setdefault("title", "task")
    r = client.post("/api/tasks", json=body, headers=HDR)
    assert r.status_code == 201, r.text
    return r.json()["id"]


# --- TaskDetail serialization ---------------------------------------------- #

def test_get_task_detail_shape(client):
    tid = _new_task(client, title="детальная")
    r = client.get(f"/api/tasks/{tid}", headers=HDR)
    assert r.status_code == 200, r.text
    body = r.json()
    for key in ("checkitems", "reminders", "subtasks", "progress", "pinned"):
        assert key in body, key
    assert body["progress"] == 0
    assert body["pinned"] is False
    assert body["checkitems"] == []


def test_get_task_detail_includes_subtasks(client):
    parent = _new_task(client, title="родитель")
    _new_task(client, title="шаг 1", parent_task_id=parent)
    r = client.get(f"/api/tasks/{parent}", headers=HDR)
    assert r.status_code == 200, r.text
    titles = {s["title"] for s in r.json()["subtasks"]}
    assert titles == {"шаг 1"}


def test_get_task_detail_404(client):
    assert client.get("/api/tasks/99999", headers=HDR).status_code == 404


# --- checkitem CRUD -------------------------------------------------------- #

def test_checkitem_crud_and_progress(client):
    tid = _new_task(client)
    c1 = client.post(f"/api/tasks/{tid}/checkitems", json={"title": "a"}, headers=HDR)
    assert c1.status_code == 201, c1.text
    c2 = client.post(f"/api/tasks/{tid}/checkitems", json={"title": "b"}, headers=HDR)
    id1 = c1.json()["id"]

    # mark first done -> 50%
    r = client.patch(f"/api/checkitems/{id1}", json={"done": True}, headers=HDR)
    assert r.status_code == 200, r.text
    assert r.json()["done"] is True
    detail = client.get(f"/api/tasks/{tid}", headers=HDR).json()
    assert detail["progress"] == 50
    assert len(detail["checkitems"]) == 2

    # delete the second -> 100%
    rd = client.delete(f"/api/checkitems/{c2.json()['id']}", headers=HDR)
    assert rd.status_code == 204
    detail = client.get(f"/api/tasks/{tid}", headers=HDR).json()
    assert detail["progress"] == 100


def test_checkitem_patch_title_only(client):
    tid = _new_task(client)
    cid = client.post(f"/api/tasks/{tid}/checkitems", json={"title": "a"}, headers=HDR).json()["id"]
    r = client.patch(f"/api/checkitems/{cid}", json={"title": "renamed"}, headers=HDR)
    assert r.status_code == 200, r.text
    assert r.json()["title"] == "renamed"


# --- reminders ------------------------------------------------------------- #

def test_put_reminders_replace(client):
    tid = _new_task(client, due_date="2026-07-28", due_time="18:00:00")
    r = client.put(
        f"/api/tasks/{tid}/reminders",
        json={"reminders": [
            {"kind": "relative", "offset_minutes": 30},
            {"kind": "absolute", "at_time": "09:00:00"},
        ]},
        headers=HDR,
    )
    assert r.status_code == 200, r.text
    assert len(r.json()) == 2
    detail = client.get(f"/api/tasks/{tid}", headers=HDR).json()
    assert len(detail["reminders"]) == 2

    # replace with empty -> cleared
    r2 = client.put(f"/api/tasks/{tid}/reminders", json={"reminders": []}, headers=HDR)
    assert r2.status_code == 200
    assert r2.json() == []


# --- PATCH recurrence completion ------------------------------------------- #

def test_patch_done_with_recurrence_generates_next(client):
    rec = {"freq": "daily", "interval": 1, "base": "due", "end": {"type": "never"}}
    tid = _new_task(
        client,
        title="ежедневно",
        due_date="2026-06-02",
        due_time="18:00:00",
        reminders=[{"kind": "relative", "offset_minutes": 30}],
    )
    # set recurrence_json first
    client.patch(f"/api/tasks/{tid}", json={"recurrence_json": rec}, headers=HDR)
    r = client.patch(f"/api/tasks/{tid}", json={"status": "done"}, headers=HDR)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["task"]["status"] == "done"
    assert body["next_task"] is not None
    assert body["next_task"]["due_date"] == (date.today() + timedelta(days=1)).isoformat()
    reminders = body["next_task"]["reminders"]
    assert len(reminders) == 1
    assert reminders[0]["kind"] == "relative"
    assert reminders[0]["offset_minutes"] == 30
    assert reminders[0]["at_time"] is None


def test_list_tasks_includes_recurrence_json_for_future_visibility(client):
    rec = {"freq": "yearly", "interval": 1, "base": "due", "end": {"type": "never"}}
    project = client.post(
        "/api/projects", json={"name": "Семья"}, headers=HDR
    )
    assert project.status_code == 201, project.text
    tid = _new_task(
        client,
        title="день рождения",
        due_date="2033-06-22",
        project_id=project.json()["id"],
    )
    response = client.patch(
        f"/api/tasks/{tid}",
        json={"recurrence_json": rec},
        headers=HDR,
    )
    assert response.status_code == 200, response.text

    listed = client.get("/api/tasks?scope=all&today=2026-07-29", headers=HDR)
    assert listed.status_code == 200, listed.text
    task = next(item for item in listed.json() if item["id"] == tid)
    assert task["recurrence_json"]["freq"] == "yearly"
    assert task["recurrence_json"]["base"] == "due"


def test_patch_wont_do(client):
    tid = _new_task(client)
    r = client.patch(f"/api/tasks/{tid}", json={"status": "wont_do"}, headers=HDR)
    assert r.status_code == 200, r.text
    assert r.json()["task"]["status"] == "wont_do"
    assert r.json()["next_task"] is None


def test_patch_pinned_and_progress(client):
    tid = _new_task(client)
    r = client.patch(f"/api/tasks/{tid}", json={"pinned": True, "progress": 40}, headers=HDR)
    assert r.status_code == 200, r.text
    assert r.json()["task"]["pinned"] is True
    assert r.json()["task"]["progress"] == 40


def _new_timed_task_with_reminder(client):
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
    return response.json()["id"]


async def test_patch_due_time_recalculates_unsent_reminder(client, db_session):
    task_id = _new_timed_task_with_reminder(client)
    task = await db_session.get(Task, task_id)
    assert task is not None
    await db_session.refresh(task, ["reminders"])
    before = task.reminders[0].fire_at

    response = client.patch(
        f"/api/tasks/{task_id}",
        headers=HDR,
        json={"due_time": "20:00:00"},
    )
    assert response.status_code == 200, response.text
    await db_session.refresh(task, ["reminders"])
    assert task.reminders[0].fire_at != before


async def test_taskdetail_style_patch_preserves_sent_reminder(client, db_session):
    task_id = _new_timed_task_with_reminder(client)
    task = await db_session.get(Task, task_id)
    assert task is not None
    await db_session.refresh(task, ["reminders"])
    sent = task.reminders[0]
    sent_id = sent.id
    sent_at = datetime(2026, 7, 27, 16, tzinfo=UTC)
    sent.sent_at = sent_at
    sent.attempts = 1
    await db_session.commit()

    response = client.patch(
        f"/api/tasks/{task_id}",
        headers=HDR,
        json={"reminders": [{"kind": "relative", "offset_minutes": 30}]},
    )
    assert response.status_code == 200, response.text
    await db_session.refresh(task, ["reminders"])
    assert len(task.reminders) == 1
    assert task.reminders[0].id == sent_id
    assert task.reminders[0].sent_at == sent_at
    assert task.reminders[0].attempts == 1


def test_atomic_patch_can_clear_date_and_reminders(client):
    task_id = _new_timed_task_with_reminder(client)
    response = client.patch(
        f"/api/tasks/{task_id}",
        headers=HDR,
        json={"due_date": None, "due_time": None, "reminders": []},
    )
    assert response.status_code == 200, response.text
    assert response.json()["task"]["reminders"] == []


def test_clearing_required_due_time_without_removing_rule_is_rejected(client):
    task_id = _new_timed_task_with_reminder(client)
    response = client.patch(
        f"/api/tasks/{task_id}", headers=HDR, json={"due_time": None}
    )
    assert response.status_code == 422
    task = client.get(f"/api/tasks/{task_id}", headers=HDR).json()
    assert task["due_time"] == "18:00:00"
