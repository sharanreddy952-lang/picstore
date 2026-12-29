"""Local Uvicorn entry point, including psycopg's Windows event-loop requirement."""
import asyncio
import sys
from pathlib import Path

import uvicorn


if __name__ == "__main__":
    if sys.platform == "win32":
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
    uvicorn.run("backend.main:app", host="127.0.0.1", port=8000, reload=True,
                reload_dirs=[str(Path(__file__).parent)])  # watching venv/ restarts (and can kill) the server
