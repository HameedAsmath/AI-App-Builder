"""Step-by-step guides the agent loads only when needed (keeps the system prompt small)."""
from functools import cache
from pathlib import Path

DIR = Path(__file__).resolve().parents[1] / "recipes"


@cache
def load_recipe(topic: str) -> str:
    return (DIR / f"{topic}.md").read_text()