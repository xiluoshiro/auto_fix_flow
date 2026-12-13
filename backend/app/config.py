"""Environment-driven settings for the AutoFixFlow control plane."""

from __future__ import annotations

import os
from dataclasses import dataclass


def _parse_bool(value: str | None, default: bool) -> bool:
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class Settings:
    database_url: str = "sqlite:///./autofixflow.db"
    adapter_mode: str = "mock"
    artifact_dir: str = "./artifacts"
    max_stage_retries: int = 3
    mock_step_delay_ms: int = 600
    seed_demo_data: bool = True
    enable_mock_role_switch: bool = True
    enable_mock_trigger: bool = True
    webhook_token: str = ""
    runner_token: str = ""
    fixed_repo_key: str = "core-storage-engine"
    fixed_repo_url: str = "https://git.internal.local/upstream/core-storage-engine.git"
    fixed_fork_repo_url: str = "https://git.internal.local/autofix-bot/core-storage-engine.git"
    default_base_branch: str = "dev_storage"

    @classmethod
    def from_env(cls) -> "Settings":
        return cls(
            database_url=os.getenv("DATABASE_URL", "sqlite:///./autofixflow.db"),
            adapter_mode=os.getenv("ADAPTER_MODE", "mock").strip().lower(),
            artifact_dir=os.getenv("ARTIFACT_DIR", "./artifacts"),
            max_stage_retries=int(os.getenv("MAX_STAGE_RETRIES", "3")),
            mock_step_delay_ms=int(os.getenv("MOCK_STEP_DELAY_MS", "600")),
            seed_demo_data=_parse_bool(os.getenv("SEED_DEMO_DATA"), True),
            enable_mock_role_switch=_parse_bool(os.getenv("ENABLE_MOCK_ROLE_SWITCH"), True),
            enable_mock_trigger=_parse_bool(os.getenv("ENABLE_MOCK_TRIGGER"), True),
            webhook_token=os.getenv("WEBHOOK_TOKEN", ""),
            runner_token=os.getenv("RUNNER_TOKEN", ""),
            fixed_repo_key=os.getenv("FIXED_REPO_KEY", "core-storage-engine"),
            fixed_repo_url=os.getenv(
                "FIXED_REPO_URL",
                "https://git.internal.local/upstream/core-storage-engine.git",
            ),
            fixed_fork_repo_url=os.getenv(
                "FIXED_FORK_REPO_URL",
                "https://git.internal.local/autofix-bot/core-storage-engine.git",
            ),
            default_base_branch=os.getenv("DEFAULT_BASE_BRANCH", "dev_storage"),
        )
