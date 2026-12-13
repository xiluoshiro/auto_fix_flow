"""Adapter registry selecting mock or prod implementation bundle."""

from __future__ import annotations

from .interfaces import AdapterBundle
from .mock.coding_agent import MockCodingAgentAdapter
from .mock.fastgpt import MockFastGPTAdapter, MockNotifierAdapter
from .mock.git_ci import MockGitAdapter, MockJenkinsAdapter
from .mock.sandbox import MockSandboxAdapter
from .prod.coding_agent import ProdCodingAgentAdapter
from .prod.fastgpt import ProdFastGPTAdapter, ProdNotifierAdapter
from .prod.git_ci import ProdGitAdapter, ProdJenkinsAdapter
from .prod.sandbox import ProdSandboxAdapter


def build_adapters(mode: str) -> AdapterBundle:
    normalized = (mode or "mock").strip().lower()
    if normalized == "mock":
        return AdapterBundle(
            sandbox=MockSandboxAdapter(),
            coding_agent=MockCodingAgentAdapter(),
            git=MockGitAdapter(),
            jenkins=MockJenkinsAdapter(),
            fastgpt=MockFastGPTAdapter(),
            notifier=MockNotifierAdapter(),
            mode="mock",
        )
    if normalized == "prod":
        return AdapterBundle(
            sandbox=ProdSandboxAdapter(),
            coding_agent=ProdCodingAgentAdapter(),
            git=ProdGitAdapter(),
            jenkins=ProdJenkinsAdapter(),
            fastgpt=ProdFastGPTAdapter(),
            notifier=ProdNotifierAdapter(),
            mode="prod",
        )
    raise ValueError(f"Unsupported ADAPTER_MODE: {mode!r}. Expected 'mock' or 'prod'.")
