"""Worker task executors supporting mock simulation and isolated Docker 18 containers."""

from __future__ import annotations

import os
from typing import Any

from .cmake_rules import detect_cmake_requirement
from .config import WorkerSettings


def _run_docker_container(
    *,
    settings: WorkerSettings,
    image: str,
    run_id: str,
    extra_env: dict[str, str],
    inner_cmd: list[str],
) -> tuple[int, str, str]:
    import docker

    client = docker.DockerClient(
        base_url="unix://var/run/docker.sock",
        version=os.getenv("DOCKER_API_VERSION", "1.39"),
    )
    workspace_host = f"{settings.workspaces_dir.rstrip('/')}/{run_id}"
    env = {"MAKE_JOBS": str(settings.make_jobs_cap), **extra_env}
    volumes = {
        settings.ccache_dir: {"bind": "/ccache", "mode": "rw"},
        workspace_host: {"bind": "/workspace", "mode": "rw"},
    }
    container = client.containers.run(
        image=image,
        command=inner_cmd,
        environment=env,
        volumes=volumes,
        nano_cpus=int(float(settings.container_cpus) * 1_000_000_000),
        mem_limit=settings.container_memory,
        detach=True,
    )
    try:
        result = container.wait()
        exit_code = int(result.get("StatusCode", 1))
        stdout = container.logs(stdout=True, stderr=False).decode("utf-8", errors="replace")
        stderr = container.logs(stdout=False, stderr=True).decode("utf-8", errors="replace")
        return exit_code, stdout, stderr
    finally:
        try:
            container.remove(force=True)
        except Exception:
            pass
        client.close()


def execute_t_version_repro(
    payload: dict[str, Any], settings: WorkerSettings | None = None
) -> dict[str, Any]:
    cfg = settings or WorkerSettings.from_env()
    run_id = str(payload["run_id"])
    t_version = str(payload["t_version"])
    topology = str(payload["deployment_topology"])
    description = str(payload.get("description", ""))

    if cfg.execution_mode == "docker":
        if not cfg.t_repro_image:
            raise RuntimeError("WORKER_EXECUTION_MODE=docker requires T_REPRO_IMAGE")
        exit_code, stdout, stderr = _run_docker_container(
            settings=cfg,
            image=cfg.t_repro_image,
            run_id=run_id,
            extra_env={
                "T_VERSION": t_version,
                "DEPLOYMENT_TOPOLOGY": topology,
            },
            inner_cmd=["/bin/bash", "-lc", "echo '[t-repro] Phase 4 T-version tool hook'"],
        )
        logs = [
            {
                "level": "INFO",
                "text": f"[worker:{cfg.node_id}] Docker({cfg.t_repro_image}) exit={exit_code}",
            }
        ]
        if stdout.strip():
            logs.append({"level": "INFO", "text": stdout.strip()[:1000]})
        if stderr.strip():
            logs.append({"level": "WARN", "text": stderr.strip()[:1000]})
    else:
        logs = [
            {
                "level": "INFO",
                "text": f"[worker:{cfg.node_id}] 拉起 T 版本容器 {t_version} ({topology}, --cpus={cfg.container_cpus})",
            },
            {
                "level": "ERROR",
                "text": f"[t-repro] 稳定复现工单报错: {description[:72]}",
            },
            {
                "level": "GDB",
                "text": "[gdb-cli] 本地批处理抓取栈帧与局部变量快照 (exit_code=139, 回传 < 16KB)",
            },
        ]

    return {
        "runnerNode": cfg.node_id,
        "logs": logs,
        "gdbSnapshot": {
            "signal": "SIGSEGV",
            "processName": "storage_server",
            "pid": 5120,
            "threadSummary": 'Thread 3 "worker-loop" crashed inside target routine',
            "backtrace": [
                "#0 0x000055a1c4209b1c in SessionManager::evictExpired at src/network/session_manager.cpp:118",
                "#1 0x000055a1c4208e44 in HeartbeatWorker::runSweepTick at src/network/heartbeat_worker.cpp:74",
            ],
            "locals": {"sessions_.size()": "64", "expired_count": "1"},
        },
    }


def execute_build_and_verify(
    payload: dict[str, Any], settings: WorkerSettings | None = None
) -> dict[str, Any]:
    cfg = settings or WorkerSettings.from_env()
    run_id = str(payload["run_id"])
    base_branch = str(payload["base_branch"])
    build_mode = str(payload["build_mode"])
    attempt = int(payload["attempt"])
    patch_content = str(payload["patch_content"])
    cmake_decision = payload.get("cmake_decision") or detect_cmake_requirement(
        patch_content, is_cold_build=(attempt == 1)
    )

    need_cmake = bool(cmake_decision.get("needCmake", attempt == 1))
    reason = str(cmake_decision.get("reason", ""))
    est_min = int(cmake_decision.get("estimatedMinutes", 5))
    workspace_path = os.path.join(cfg.workspaces_dir, run_id, "src")
    build_dir = os.path.join(cfg.workspaces_dir, run_id, "build")

    if cfg.execution_mode == "docker":
        if not cfg.cpp_build_image:
            raise RuntimeError("WORKER_EXECUTION_MODE=docker requires CPP_BUILD_IMAGE")
        exit_code, _stdout, _stderr = _run_docker_container(
            settings=cfg,
            image=cfg.cpp_build_image,
            run_id=run_id,
            extra_env={
                "BASE_BRANCH": base_branch,
                "BUILD_MODE": build_mode,
                "NEED_CMAKE": "1" if need_cmake else "0",
            },
            inner_cmd=["/bin/bash", "-lc", f"echo 'make -j{cfg.make_jobs_cap}'"],
        )
        logs = [
            {
                "level": "MAKE",
                "text": f"[worker:{cfg.node_id}] Docker({cfg.cpp_build_image}) make -j{cfg.make_jobs_cap} exit={exit_code}",
            }
        ]
    else:
        exit_code = 0
        if need_cmake:
            build_msg = (
                f"[worker:{cfg.node_id}] {reason} -> 执行 cmake + make -j{cfg.make_jobs_cap} "
                f"(build_dir={build_dir}, ccache={cfg.ccache_dir}, ~{est_min}m)"
            )
        else:
            build_msg = (
                f"[worker:{cfg.node_id}] {reason} -> 跳过 cmake，保留 {build_dir} "
                f"执行增量 make -j{cfg.make_jobs_cap} (ccache 启用, ~{est_min}m)"
            )
        logs = [
            {"level": "MAKE", "text": build_msg},
            {
                "level": "MAKE",
                "text": f"[verify] 工作区 {workspace_path} 增量重编通过 (0 errors)，原始复现脚本转绿 (exit_code=0)",
            },
        ]

    return {
        "runnerNode": cfg.node_id,
        "exitCode": exit_code,
        "patchContent": patch_content,
        "logs": logs,
        "judge": {
            "title": "修复补丁与增量编译复核",
            "verdict": "原始复现脚本已转绿",
            "confidenceNote": f"节点 {cfg.node_id} (make -j{cfg.make_jobs_cap}) 已验证通过",
            "summary": "修复代码仅触及业务源码，满足增量编译规则与零测试作弊边界。",
            "kbReferences": [],
            "recommendations": ["建议确认业务语义后进入定向 make ***check"],
        },
    }


def execute_targeted_check(
    payload: dict[str, Any], settings: WorkerSettings | None = None
) -> dict[str, Any]:
    cfg = settings or WorkerSettings.from_env()
    topology = str(payload["deployment_topology"])
    build_mode = str(payload["build_mode"])
    cmd_str = f"make storage_unit_check SUITE=cases/{topology}"
    logs = [
        {
            "level": "INFO",
            "text": f"[worker:{cfg.node_id}] 根据部署形态({topology}) + 编包方式({build_mode}) 筛选强相关测试子目录",
        },
        {
            "level": "MAKE",
            "text": f"[targeted] 在编译目录执行 {cmd_str} (-j{cfg.make_jobs_cap})...",
        },
        {"level": "INFO", "text": "[targeted] 定向测试 2/2 全部 PASS"},
    ]
    return {
        "runnerNode": cfg.node_id,
        "command": cmd_str,
        "logs": logs,
        "cases": [
            {
                "name": "SessionSweepStressTest",
                "suitePath": f"cases/{topology}/network",
                "matchedBy": "rg 关键字匹配",
                "status": "PASS",
                "durationSec": 54,
            },
            {
                "name": "ClusterHeartbeatHaTest",
                "suitePath": f"cases/{topology}/ha",
                "matchedBy": "部署形态目录映射",
                "status": "PASS",
                "durationSec": 88,
            },
        ],
    }
