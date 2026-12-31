"""Wraply API: payments, orders, photo uploads and the AI gifting assistant.

Dev:  uvicorn backend.main:app --reload --port 8000
Prod: single worker (in-memory limits): uvicorn backend.main:app --host 0.0.0.0 --port 8000
"""
from __future__ import annotations

import logging
import re
import secrets
import time
from contextlib import AsyncExitStack, asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.middleware.sessions import SessionMiddleware

from .catalog import router as catalog_router
from .config import get_settings, production_problems
from .db import connect, init_db, postgres_conninfo
from .design_previews import router as designs_router
from .logging_setup import configure_logging, request_id_var
from .routes_admin import router as admin_router
from .routes_auth import router as auth_router
from .routes_cart import router as cart_router
from .routes_payments import router as payments_router
from .storage import get_storage
from .uploads import router as uploads_router

log = logging.getLogger("wraply")
MAX_JSON_BYTES = 1_000_000  # every JSON endpoint; uploads enforce their own (larger) cap while streaming
_RID = re.compile(r"^[A-Za-z0-9_.-]{1,64}$")


@asynccontextmanager
async def lifespan(app: FastAPI):
    s = get_settings()
    configure_logging()
    if s.env == "production":
        problems = production_problems(s)
        if problems:
            raise RuntimeError("Refusing to start in production:\n - " + "\n - ".join(problems))
        if s.razorpay_key_id.startswith("rzp_test_"):
            log.warning("Running in production with Razorpay TEST keys")
    init_db()
    get_storage()  # creates the uploads directory
    app.state.agent = None
    async with AsyncExitStack() as stack:
        if s.openai_api_key:
            # Imported lazily so payments keep working even if the AI dependencies are not installed.
            from .agent.graph import build_agent

            if s.database_url:
                from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
                from psycopg import AsyncConnection
                from psycopg.rows import dict_row
                from psycopg_pool import AsyncConnectionPool

                conninfo = postgres_conninfo(s.database_url)
                async with await AsyncConnection.connect(conninfo, autocommit=True, row_factory=dict_row) as pg:
                    await pg.execute("CREATE SCHEMA IF NOT EXISTS wraply_agent")
                    exposure = await (await pg.execute(
                        "SELECT EXISTS (SELECT 1 FROM pg_namespace n, "
                        "LATERAL aclexplode(COALESCE(n.nspacl, acldefault('n', n.nspowner))) a "
                        "WHERE n.nspname='wraply_agent' AND a.grantee=0 AND a.privilege_type='USAGE') "
                        "OR EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('anon', 'authenticated') "
                        "AND has_schema_privilege(oid, 'wraply_agent', 'USAGE')) AS exposed"
                    )).fetchone()
                    if exposure["exposed"]:
                        raise RuntimeError("The wraply_agent schema must not be accessible to PUBLIC, anon, or authenticated")

                async def configure_checkpoint_connection(conn):
                    await conn.execute("SET search_path TO wraply_agent")

                pool = AsyncConnectionPool(
                    conninfo, kwargs={"autocommit": True, "prepare_threshold": 0, "row_factory": dict_row},
                    min_size=1, max_size=2, open=False, configure=configure_checkpoint_connection,
                    check=AsyncConnectionPool.check_connection,
                )
                await stack.enter_async_context(pool)
                await pool.wait()
                saver = AsyncPostgresSaver(pool)
                await saver.setup()
            else:
                from langgraph.checkpoint.sqlite.aio import AsyncSqliteSaver

                Path(s.checkpoint_path).parent.mkdir(parents=True, exist_ok=True)
                saver = await stack.enter_async_context(AsyncSqliteSaver.from_conn_string(s.checkpoint_path))
            app.state.agent = build_agent(saver)
            log.info("AI assistant enabled (model=%s)", s.agent_model)
        else:
            log.warning("OPENAI_API_KEY not set: AI assistant disabled")
        log.info("startup complete (env=%s)", s.env)
        yield


_prod = get_settings().env == "production"
app = FastAPI(
    title="Wraply API",
    lifespan=lifespan,
    docs_url=None if _prod else "/docs",
    redoc_url=None,
    openapi_url=None if _prod else "/openapi.json",
)

app.add_middleware(
    SessionMiddleware,
    secret_key=get_settings().auth_secret or secrets.token_urlsafe(32),
    session_cookie="wraply_oauth",
    max_age=600,
    same_site="lax",
    https_only=_prod,
    path="/api/auth",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().allowed_origins,
    allow_credentials=False,  # no cookies are used
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type", "X-Filename"],
)


@app.middleware("http")
async def request_context(request: Request, call_next):
    incoming = request.headers.get("x-request-id", "")
    rid = incoming if _RID.match(incoming) else secrets.token_hex(8)
    token = request_id_var.set(rid)
    started = time.monotonic()
    try:
        length = request.headers.get("content-length", "")
        if request.url.path != "/api/uploads" and length.isdigit() and int(length) > MAX_JSON_BYTES:
            response = JSONResponse({"detail": "Request too large"}, status_code=413)
        else:
            try:
                response = await call_next(request)
            except Exception:
                log.exception("unhandled error")
                response = JSONResponse({"detail": "Something went wrong on our side.", "request_id": rid}, status_code=500)
        response.headers["X-Request-ID"] = rid
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        # Log path only (no query string, no body): requests can carry phone numbers and addresses.
        log.info("%s %s -> %s %dms", request.method, request.url.path, response.status_code,
                 (time.monotonic() - started) * 1000)
        return response
    finally:
        request_id_var.reset(token)


@app.get("/healthz")
def healthz():
    """Liveness: the process is up."""
    return {"ok": True}


@app.get("/readyz")
def readyz(request: Request):
    """Readiness: dependencies work. Point your load balancer / uptime monitor here."""
    problems = []
    try:
        with connect() as conn:
            conn.execute("SELECT 1").fetchone()
    except Exception:
        problems.append("database")
    try:
        get_storage().check()
    except Exception:
        problems.append("storage")
    body = {"ready": not problems, "problems": problems, "assistant": request.app.state.agent is not None}
    return JSONResponse(body, status_code=200 if not problems else 503)


app.include_router(catalog_router)
app.include_router(payments_router)
app.include_router(uploads_router)
app.include_router(admin_router)
app.include_router(auth_router)
app.include_router(cart_router)
app.include_router(designs_router)

try:  # mounted only when the AI dependencies are installed
    from .agent.routes import router as agent_router

    app.include_router(agent_router)
except ImportError:  # pragma: no cover
    logging.getLogger("wraply").warning("Agent dependencies missing; /api/agent/* not mounted")
