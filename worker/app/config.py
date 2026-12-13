"""Environment configuration for elastic execution worker nodes."""

from __future__ import annotations

import os
import socket
from dataclasses import dataclass


@dataclass(frozen=True)
class WorkerSettings:
    broker_url: str = "redis://valkey:6379/0"
    result_backend: str = "redis://valkey:6379/0"
    control_plane_url: str = "http://backend:24800"
    runner_token: str = ""
    node_id: str = "node-worker-01"
    hostname: str = "worker-node.internal"
    role_label: str = "编译节点（构建与 T 版复现）"
    cpu_model: str = "Intel(R) Xeon(R) Gold 6151 CPU @ 3.00GHz"
    cpu_cores: int = 16
    docker_version: str = "18.09.9"
    queues: tuple[str, ...] = ("cpp_build", "t_repro")
    max_concurrency: int = 1
    make_jobs_cap: int = 4
    container_cpus: str = "4"
    container_memory: str = "8g"
    ccache_dir: str = "/var/lib/autofix/ccache"
    workspaces_dir: str = "/var/lib/autofix/workspaces"
    execution_mode: str = "mock"
    t_repro_image: str = ""
    cpp_build_image: str = ""
    heartbeat_interval_sec: int = 15

    @classmethod
    def from_env(cls) -> "WorkerSettings":
        valkey_url = os.getenv("VALKEY_URL") or os.getenv("CELERY_BROKER_URL", "redis://valkey:6379/0")
        result_backend = os.getenv("CELERY_RESULT_BACKEND") or valkey_url
        queues_raw = os.getenv("RUNNER_QUEUES", "cpp_build,t_repro")
        queues = tuple(q.strip() for q in queues_raw.split(",") if q.strip()) or ("cpp_build", "t_repro")
        host_default = socket.gethostname() or "worker-node.internal"
        return cls(
            broker_url=valkey_url,
            result_backend=result_backend,
            control_plane_url=os.getenv("CONTROL_PLANE_URL", "http://backend:24800").rstrip("/"),
            runner_token=os.getenv("RUNNER_TOKEN", ""),
            node_id=os.getenv("RUNNER_NODE_ID", f"node-{host_default}"),
            hostname=os.getenv("RUNNER_HOSTNAME", host_default),
            role_label=os.getenv("RUNNER_ROLE_LABEL", "编译节点（构建与 T 版复现）"),
            cpu_model=os.getenv("RUNNER_CPU_MODEL", "Intel(R) Xeon(R) Gold 6151 CPU @ 3.00GHz"),
            cpu_cores=int(os.getenv("RUNNER_CPU_CORES", "16")),
            docker_version=os.getenv("RUNNER_DOCKER_VERSION", "18.09.9"),
            queues=queues,
            max_concurrency=int(os.getenv("RUNNER_CONCURRENCY", "1")),
            make_jobs_cap=int(os.getenv("MAKE_JOBS_CAP", "4")),
            container_cpus=os.getenv("CONTAINER_CPUS", "4"),
            container_memory=os.getenv("CONTAINER_MEMORY", "8g"),
            ccache_dir=os.getenv("CCACHE_DIR", "/var/lib/autofix/ccache"),
            workspaces_dir=os.getenv("WORKSPACES_DIR", "/var/lib/autofix/workspaces"),
            execution_mode=os.getenv("WORKER_EXECUTION_MODE", "mock").strip().lower(),
            t_repro_image=os.getenv("T_REPRO_IMAGE", "").strip(),
            cpp_build_image=os.getenv("CPP_BUILD_IMAGE", "").strip(),
            heartbeat_interval_sec=int(os.getenv("HEARTBEAT_INTERVAL_SEC", "15")),
        )
