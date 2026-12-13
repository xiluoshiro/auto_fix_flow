"""FastAPI application factory and lifespan lifecycle."""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .adapters.registry import build_adapters
from .api.routes import router
from .config import Settings
from .core.database import build_engine, build_session_factory, init_db, wait_for_db
from .core.event_bus import SSEEventBus
from .core.orchestrator import PipelineOrchestrator
from .core.seed import seed_initial_data

logging.basicConfig(level=logging.INFO)


def create_app(settings: Settings | None = None) -> FastAPI:
    cfg = settings or Settings.from_env()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        engine = build_engine(cfg.database_url)
        wait_for_db(engine)
        init_db(engine)
        session_factory = build_session_factory(engine)
        seed_initial_data(session_factory, cfg)

        adapters = build_adapters(cfg.adapter_mode, cfg)
        event_bus = SSEEventBus()
        orchestrator = PipelineOrchestrator(
            session_factory=session_factory,
            adapters=adapters,
            event_bus=event_bus,
            settings=cfg,
        )

        app.state.settings = cfg
        app.state.engine = engine
        app.state.session_factory = session_factory
        app.state.orchestrator = orchestrator

        try:
            yield
        finally:
            await orchestrator.shutdown()
            engine.dispose()

    app = FastAPI(
        title="AutoFixFlow Control Plane",
        version="0.2.0",
        lifespan=lifespan,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.include_router(router)
    return app


app = create_app()
