from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    telegram_bot_token: str
    owner_telegram_id: int
    database_url: str
    redis_url: str = "redis://localhost:6379/0"
    app_timezone: str = "Europe/Prague"
    mini_app_initdata_max_age_sec: int = 86400
    mini_app_dist_dir: str = "frontend/dist"
    # Хранилище вложений (фото). Telegram-фото кэшируются сюда по file_id,
    # фото с устройства лежат тут постоянно (том planner_media:/data/media в prod).
    media_dir: str = "/data/media"
    log_level: str = "INFO"
    # PWA (вход вне Telegram): device-токен + URL приложения для команды /applink.
    # pwa_token=None → PWA-вход выключен (только Telegram initData).
    pwa_token: str | None = None
    pwa_app_url: str = "https://planner.188.245.42.4.nip.io/app/"
    # Агент-тренер (workout-лог): LLM-разбор сессии. None → фолбэк-текст без LLM.
    anthropic_api_key: str | None = None
    coach_model: str = "claude-haiku-4-5-20251001"


@lru_cache
def get_settings() -> Settings:
    return Settings()
