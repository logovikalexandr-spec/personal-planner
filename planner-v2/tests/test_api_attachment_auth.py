"""Байты вложения — только под заголовками авторизации (аудит ALEX 12.10 F043): ключ владельца и initData в адресе
картинки больше не принимаются."""
import pytest_asyncio
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import async_sessionmaker

from planner.api.app import create_app
from planner.api.deps import get_db
from tests.test_auth_initdata import make_init_data


@pytest_asyncio.fixture
async def client(db_engine):
    app = create_app()
    maker = async_sessionmaker(db_engine, expire_on_commit=False)

    async def _override():
        async with maker() as s:
            yield s

    app.dependency_overrides[get_db] = _override
    return TestClient(app)


def test_query_auth_no_longer_accepted(client):
    init = make_init_data()
    assert client.get("/api/attachments/1/file", params={"init": init}).status_code == 401
    assert client.get("/api/attachments/1/file", params={"token": "secret"}).status_code == 401


def test_header_auth_reaches_the_file(client):
    r = client.get("/api/attachments/999/file", headers={"X-Telegram-Init-Data": make_init_data()})
    assert r.status_code == 404  # прошли авторизацию; такого вложения нет
