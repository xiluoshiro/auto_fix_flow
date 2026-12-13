"""Pytest fixtures for isolated temp SQLite DB and TestClient."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.config import Settings  # noqa: E402
from app.main import create_app  # noqa: E402


@pytest.fixture()
def client(tmp_path: Path):
    db_file = tmp_path / "test_autofixflow.db"
    artifact_dir = tmp_path / "artifacts"
    settings = Settings(
        database_url=f"sqlite:///{db_file.as_posix()}",
        adapter_mode="mock",
        artifact_dir=str(artifact_dir),
        max_stage_retries=3,
        mock_step_delay_ms=10,
        seed_demo_data=True,
        enable_mock_role_switch=True,
        enable_mock_trigger=True,
        webhook_token="test-hook-secret",
        runner_token="test-runner-secret",
    )
    app = create_app(settings)
    with TestClient(app) as tc:
        yield tc
