from functools import lru_cache
from typing import Literal

from pydantic import PostgresDsn, RedisDsn
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_name: str = "loveable-api"
    environment: Literal["local", "test", "production"] = "local"
    debug: bool = False
    database_url: PostgresDsn
    jwt_secret: str
    jwt_expire_days: int = 7
    anthropic_api_key: str
    agent_model: str = "claude-opus-5-5"
    e2b_api_key: str

    supabase_client_id: str
    supabase_client_secret: str
    supabase_redirect_uri: str
    supabase_region: str = "ap-south-1"
    encryption_key: str

    r2_account_id: str
    r2_access_key_id: str
    r2_secret_access_key: str
    r2_bucket: str = "loveable-projects"

    vercel_token: str = ""
    vercel_team_id: str = ""   # empty → personal account

    memory_model: str = "claude-haiku-4-5"

    redis_url: RedisDsn = "redis://localhost:6379/0"


@lru_cache
def get_settings() -> Settings:
    return Settings()