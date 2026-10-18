import pytest
import pytest_asyncio
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import async_sessionmaker

from planner.api.app import create_app
from planner.api.deps import get_db
from tests.test_auth_initdata import make_init_data

HDR = {"X-Telegram-Init-Data": make_init_data()}


@pytest_asyncio.fixture
async def client(db_engine, db_session):
    app = create_app()
    maker = async_sessionmaker(db_engine, expire_on_commit=False)

    async def _override():
        async with maker() as s:
            yield s

    app.dependency_overrides[get_db] = _override
    return TestClient(app)


def test_workout_api_roundtrip(client):
    ex = client.post("/api/exercises", json={"name": "Присед", "muscle_group": "quads"}, headers=HDR).json()
    ws = client.post("/api/workouts", json={"project_id": 1, "date": "2026-06-22"}, headers=HDR)
    assert ws.status_code == 201, ws.text
    sid = ws.json()["id"]
    r = client.put(f"/api/workouts/{sid}/sets", json={"sets": [
        {"exercise_id": ex["id"], "set_index": 0, "weight": 75, "reps": 8, "rpe": 8}
    ]}, headers=HDR)
    assert r.status_code == 200, r.text
    assert len(r.json()["sets"]) == 1
    hist = client.get(f"/api/exercises/{ex['id']}/history", headers=HDR).json()
    assert hist[0]["best_set"]["weight"] == 75
    # отмена
    d = client.delete(f"/api/workouts/{sid}", headers=HDR)
    assert d.status_code == 204
    assert client.get(f"/api/workouts/{sid}", headers=HDR).status_code == 404


def test_complete_counts_without_ai(client):
    """«Завершить» — веса считает код сразу; фоновой задачи ИИ нет (решение 18.10)."""
    import planner.api.routes.workouts as wr

    assert not hasattr(wr.coach, "analyze_session")
    new = {"project_id": 1, "date": "2026-06-22"}
    ws = client.post("/api/workouts", json=new, headers=HDR).json()
    r = client.post(f"/api/workouts/{ws['id']}/complete", json={"review_note": "ок"}, headers=HDR)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["completed"] is True and body["changes"] == {"items": [], "records": []}
    assert body["server_now"] and body["rest"] is None


@pytest.mark.asyncio
async def test_program_api_flow(client, db_session, monkeypatch):
    from tests.test_program import build

    ex, _, _ = await build(db_session)
    sq = ex["Приседания со штангой"].id
    sent = []

    async def fake_push(text):
        sent.append(text)

    import planner.services.coach as coach
    monkeypatch.setattr(coach, "notify_owner", fake_push)

    nxt = client.get("/api/projects/1/workouts/next", params={"on": "2026-10-19"}, headers=HDR)
    assert nxt.status_code == 200, nxt.text
    assert nxt.json()["template"]["name"] == "Низ · Сила (A)"
    r = client.post("/api/projects/1/workouts/start", json={"date": "2026-10-19"}, headers=HDR)
    assert r.status_code == 201, r.text
    sid = r.json()["id"]
    assert r.json()["plan"]["block"]["num"] == 1 and r.json()["rest"] is None
    again = client.post("/api/projects/1/workouts/start", json={"date": "2026-10-19"}, headers=HDR)
    assert again.json()["id"] == sid
    sets = [{"exercise_id": sq, "set_index": i, "weight": 100, "reps": 6, "rpe": 8, "done": True}
            for i in range(4)]
    r = client.put(f"/api/workouts/{sid}/sets", json={"sets": sets}, headers=HDR)
    assert r.status_code == 200, r.text
    assert r.json()["rest"]["rest_s"] == 180 and r.json()["sets"][0]["done_at"]
    r = client.post(f"/api/workouts/{sid}/complete", json={"review_note": "легко"}, headers=HDR)
    assert r.json()["changes"]["items"][0]["to"] == 105
    q = client.get("/api/workouts/queue", headers=HDR)
    assert q.status_code == 200, q.text
    assert set(q.json()["context"]) == {"program", "health", "rules"}
    assert [i["id"] for i in q.json()["items"]] == [sid]
    r = client.post(f"/api/workouts/{sid}/letter", json={"text": "**Присед** +5 кг"}, headers=HDR)
    assert r.status_code == 200, r.text
    assert r.json()["coach_note"] == "Присед +5 кг" and r.json()["noted_at"]
    assert sent and sent[0].endswith("Присед +5 кг")
    dup = client.post(f"/api/workouts/{sid}/letter", json={"text": "ещё"}, headers=HDR)
    assert dup.status_code == 409
    missing = client.post("/api/workouts/999/letter", json={"text": "x"}, headers=HDR)
    assert missing.status_code == 404
    assert client.get("/api/workouts/queue", headers=HDR).json()["items"] == []


def test_next_without_templates_404(client):
    r = client.get("/api/projects/77/workouts/next", headers=HDR)
    assert r.status_code == 404
    r = client.post("/api/projects/77/workouts/start", json={}, headers=HDR)
    assert r.status_code == 404


@pytest.mark.asyncio
async def test_seed_idempotent(db_session):
    from planner.db.seed_workout import seed_workout
    from planner.services import workouts as svc
    await seed_workout(db_session, project_id=1)
    await db_session.commit()
    n1 = len(await svc.list_exercises(db_session))
    await seed_workout(db_session, project_id=1)
    await db_session.commit()
    n2 = len(await svc.list_exercises(db_session))
    assert n1 == n2 and n1 >= 20
    tpls = await svc.list_templates(db_session, 1)
    assert [t.name for t in tpls] == ["Верх-Сила", "Низ-Квадрицепс", "Верх-Гипертрофия", "Низ-Задняя цепь"]
