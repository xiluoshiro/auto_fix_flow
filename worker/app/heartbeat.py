"""Self-registration and periodic heartbeat reporter for elastic runner nodes."""

from __future__ import annotations

import logging
import threading
from typing import Any

import httpx

from .config import WorkerSettings

logger = logging.getLogger(__name__)


class ActiveTaskCounter:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._count = 0

    def increment(self) -> int:
        with self._lock:
            self._count += 1
            return self._count

    def decrement(self) -> int:
        with self._lock:
            self._count = max(0, self._count - 1)
            return self._count

    @property
    def value(self) -> int:
        with self._lock:
            return self._count


ACTIVE_TASK_COUNTER = ActiveTaskCounter()


class HeartbeatReporter:
    """Sends NodeHeartbeatRequest payloads to the control plane."""

    def __init__(
        self,
        settings: WorkerSettings | None = None,
        counter: ActiveTaskCounter = ACTIVE_TASK_COUNTER,
    ) -> None:
        self.settings = settings or WorkerSettings.from_env()
        self.counter = counter
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None

    def build_payload(self) -> dict[str, Any]:
        active = self.counter.value
        status = "BUSY" if active >= self.settings.max_concurrency else "ONLINE"
        return {
            "nodeId": self.settings.node_id,
            "hostname": self.settings.hostname,
            "roleLabel": self.settings.role_label,
            "cpuModel": self.settings.cpu_model,
            "cpuCores": self.settings.cpu_cores,
            "dockerVersion": self.settings.docker_version,
            "queues": list(self.settings.queues),
            "maxConcurrency": self.settings.max_concurrency,
            "activeTasks": active,
            "makeJobsCap": self.settings.make_jobs_cap,
            "ccacheEnabled": True,
            "ccacheHitRate": "0%",
            "status": status,
        }

    def send_once(self, client: Any | None = None) -> httpx.Response:
        headers: dict[str, str] = {}
        if self.settings.runner_token:
            headers["X-Runner-Token"] = self.settings.runner_token
        payload = self.build_payload()

        if client is not None:
            return client.post("/api/v1/nodes/heartbeat", json=payload, headers=headers)

        url = f"{self.settings.control_plane_url}/api/v1/nodes/heartbeat"
        with httpx.Client(trust_env=False, timeout=5.0) as http_client:
            return http_client.post(url, json=payload, headers=headers)

    def _run_loop(self) -> None:
        while not self._stop_event.is_set():
            try:
                resp = self.send_once()
                if resp.status_code >= 400:
                    logger.warning(
                        "Heartbeat rejected (%s): %s", resp.status_code, resp.text[:200]
                    )
            except Exception as exc:  # pragma: no cover - transient network resilience
                logger.warning("Heartbeat delivery failed: %s", exc)
            self._stop_event.wait(timeout=max(5, self.settings.heartbeat_interval_sec))

    def start(self) -> None:
        if self._thread is not None and self._thread.is_alive():
            return
        self._stop_event.clear()
        self._thread = threading.Thread(
            target=self._run_loop, name="autofix-heartbeat", daemon=True
        )
        self._thread.start()

    def stop(self) -> None:
        self._stop_event.set()
        if self._thread is not None:
            self._thread.join(timeout=2.0)
            self._thread = None
