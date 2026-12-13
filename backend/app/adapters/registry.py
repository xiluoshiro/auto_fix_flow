"""Adapter registry selecting mock or prod implementation bundle."""

from __future__ import annotations

from ..config import Settings
from .celery_sandbox import CelerySandboxAdapter
from .interfaces import AdapterBundle
from .mock.coding_agent import MockCodingAgentAdapter
from .mock.fastgpt import MockFastGPTAdapter, MockNotifierAdapter
from .mock.git_ci import MockGitAdapter, MockJenkinsAdapter
from .mock.sandbox import MockSandboxAdapter
from .opencode import OpenCodeCodingAgentAdapter
from .prod.coding_agent import ProdCodingAgentAdapter
from .prod.fastgpt import ProdFastGPTAdapter, ProdNotifierAdapter
from .prod.git_ci import ProdGitAdapter, ProdJenkinsAdapter
from .prod.sandbox import ProdSandboxAdapter


def build_adapters(mode: str, settings: Settings | None = None) -> AdapterBundle:
    cfg = settings or Settings()
    normalized = (mode or "mock").strip().lower()
    if normalized == "mock":
        sandbox = (
            CelerySandboxAdapter(cfg)
            if cfg.sandbox_dispatch_mode == "celery"
            else MockSandboxAdapter()
        )
        coding_agent = (
            OpenCodeCodingAgentAdapter(cfg)
            if cfg.coding_agent_mode == "opencode"
            else MockCodingAgentAdapter()
        )
        return AdapterBundle(
            sandbox=sandbox,
            coding_agent=coding_agent,
            git=MockGitAdapter(),
            jenkins=MockJenkinsAdapter(),
            fastgpt=MockFastGPTAdapter(),
            notifier=MockNotifierAdapter(),
            mode="mock",
        )
    if normalized == "prod":
        sandbox = (
            CelerySandboxAdapter(cfg)
            if cfg.sandbox_dispatch_mode == "celery"
            else ProdSandboxAdapter()
        )
        coding_agent = (
            OpenCodeCodingAgentAdapter(cfg)
            if cfg.coding_agent_mode == "opencode"
            else ProdCodingAgentAdapter()
        )
        return AdapterBundle(
            sandbox=sandbox,
            coding_agent=coding_agent,
            git=ProdGitAdapter(),
            jenkins=ProdJenkinsAdapter(),
            fastgpt=ProdFastGPTAdapter(),
            notifier=ProdNotifierAdapter(),
            mode="prod",
        )
    raise ValueError(f"Unsupported ADAPTER_MODE: {mode!r}. Expected 'mock' or 'prod'.")
