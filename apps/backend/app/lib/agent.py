import asyncio
import uuid

import httpx
from deepagents import create_deep_agent
from e2b import Sandbox
from langchain_anthropic import ChatAnthropic
from langchain_core.tools import tool
from langchain_e2b import E2BSandbox
from sqlalchemy import update

from app.lib.config import get_settings
from app.lib.db import SessionLocal
from app.lib.sandbox import APP_DIR
from app.lib.supabase import create_supabase_project, get_access_token, run_migration
from app.models import Project

SYSTEM_PROMPT = """You are an expert Next.js engineer building the user's app.

The app is a Next.js (App Router, TypeScript, Tailwind) project at /home/user/app.
The dev server is already running with hot reload, so the user sees your changes instantly.

Rules:
- Read existing files before editing them.
- Install packages with: cd /home/user/app && npm install <pkg>
- Never start or restart the dev server.
- Never remove allowedDevOrigins from next.config.ts (the preview needs it).
- For multi-step work, first call write_todos with a short plan, and update it as you finish steps.
- Before each group of actions, write ONE short sentence telling the user what you're about to do
  (e.g. "Setting up the database table for todos."). Keep it brief, no code in chat.
- Keep /home/user/app/.loveable/notes.md up to date: short bullet points about THIS app
  (data model and Supabase tables, main features, design decisions, known limitations).
  Update it at the end of any turn that changed these. Max ~60 lines. Never put secrets in it.
- "User preferences" below are learned from past projects; follow them unless the user says otherwise.
- "User preferences" in the <context> block are learned from past projects; follow them unless the user says otherwise.

Database (only if the app needs to save data):
1. Call create_database (once). It writes NEXT_PUBLIC_SUPABASE_URL and
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY into .env.local.
2. Call run_sql_migration to create tables. Always enable row level security and add policies.
   This app has no login yet, so allow the anon role to select/insert/update/delete.
3. npm install @supabase/supabase-js, create lib/supabase.ts with createClient(url, key)
   using those env vars, and use it from client components.

When done, briefly tell the user what you built."""


def build_agent(sandbox: Sandbox, project_id: uuid.UUID, user_id: uuid.UUID):
    # Tools are defined inside build_agent so they know which project and user they belong to

    @tool
    async def create_database() -> str:
        """Create the app's Supabase database (only once) and write its URL and publishable key to .env.local. Takes 1-3 minutes."""
        token = await get_access_token(user_id)
        if not token:
            return "Supabase is not connected. Ask the user to click 'Connect Supabase' and then send their message again."
        try:
            async with SessionLocal() as db:
                project = await db.get(Project, project_id)
                ref, url, key, name = project.supabase_ref, project.supabase_url, project.supabase_key, project.name

            if not ref:  # create only once per project
                created = await create_supabase_project(token, f"loveable-{name}"[:40])
                ref, url, key = created["ref"], created["url"], created["key"]
                async with SessionLocal() as db:
                    await db.execute(
                        update(Project).where(Project.id == project_id)
                        .values(supabase_ref=ref, supabase_url=url, supabase_key=key)
                    )
                    await db.commit()

            env = f"NEXT_PUBLIC_SUPABASE_URL={url}\nNEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY={key}\n"
            await asyncio.to_thread(sandbox.files.write, f"{APP_DIR}/.env.local", env)
            return "Database ready. Env vars written to .env.local."
        except Exception as e:
            return f"Failed to create database: {e}"

    @tool
    async def run_sql_migration(name: str, sql: str) -> str:
        """Apply a SQL migration (tables, RLS policies) to the app's database. Call create_database first. name is short snake_case, e.g. create_todos."""
        token = await get_access_token(user_id)
        async with SessionLocal() as db:
            project = await db.get(Project, project_id)
        if not token or not project.supabase_ref:
            return "No database yet. Call create_database first."
        try:
            await run_migration(token, project.supabase_ref, name, sql)
            return f"Migration '{name}' applied."
        except httpx.HTTPStatusError as e:
            return f"Migration failed: {e.response.text}"  # the agent reads this and fixes its SQL

    settings = get_settings()
    model = ChatAnthropic(model=settings.agent_model, api_key=settings.anthropic_api_key, max_tokens=16000)
    return create_deep_agent(
        model=model,
        system_prompt=SYSTEM_PROMPT,
        tools=[create_database, run_sql_migration],
        backend=E2BSandbox(sandbox=sandbox),
    )