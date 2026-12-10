from fastapi import FastAPI

from app.routes.health import router as health_router
from app.routes.auth import router as auth_router
from app.routes.project import router as projects_router
from app.routes.chat import router as chat_router
from app.routes.memory import router as memory_router
from app.lib.config import get_settings
from app.routes.supabase import router as supabase_router
from pathlib import Path
from dotenv import load_dotenv

from app.routes.publish import router as publish_router
from app.routes.files import router as files_router
from app.routes.runs import router as runs_router


# LangSmith reads its settings from os.environ, so load .env into it just for langsmith to work
load_dotenv(Path(__file__).resolve().parents[1] / ".env")


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title=settings.app_name,
        debug=settings.debug,
        docs_url="/api/docs",
        redoc_url=None,
        openapi_url="/api/openapi.json",
    )
    app.include_router(health_router, prefix="/api")
    app.include_router(auth_router, prefix="/api")
    app.include_router(projects_router, prefix="/api")
    app.include_router(chat_router, prefix="/api")
    app.include_router(supabase_router, prefix="/api")
    app.include_router(memory_router, prefix="/api")
    app.include_router(publish_router, prefix="/api")
    app.include_router(files_router, prefix="/api")
    app.include_router(runs_router, prefix="/api")
    return app


app = create_app()