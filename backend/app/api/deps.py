"""FastAPI dependencies for settings, orchestrator, RBAC, and token validation."""

from __future__ import annotations

from fastapi import Depends, HTTPException, Request

from ..config import Settings
from ..core.orchestrator import PipelineOrchestrator
from ..schemas import AuthUserSchema, UserRole

DEMO_USERS: dict[UserRole, AuthUserSchema] = {
    "viewer": AuthUserSchema(id="emp-3001", employee_no="E3001", name="王工 (viewer)", role="viewer"),
    "reviewer": AuthUserSchema(id="emp-1024", employee_no="E1024", name="张工 (reviewer)", role="reviewer"),
    "admin": AuthUserSchema(id="emp-0001", employee_no="E0001", name="陈工 (admin)", role="admin"),
}


def get_settings(request: Request) -> Settings:
    return request.app.state.settings


def get_orchestrator(request: Request) -> PipelineOrchestrator:
    return request.app.state.orchestrator


def get_current_user(
    request: Request,
    settings: Settings = Depends(get_settings),
) -> AuthUserSchema:
    if settings.enable_mock_role_switch:
        demo_role = (request.headers.get("X-Demo-Role") or "").strip().lower()
        if demo_role in {"viewer", "reviewer", "admin"}:
            return DEMO_USERS[demo_role]  # type: ignore[index]

    sso_user = (request.headers.get("X-Remote-User") or "").strip()
    if sso_user:
        sso_name = (request.headers.get("X-Remote-User-Name") or sso_user).strip()
        sso_role = (request.headers.get("X-Remote-User-Role") or "reviewer").strip().lower()
        role: UserRole = (
            sso_role if sso_role in {"viewer", "reviewer", "admin"} else "reviewer"  # type: ignore[assignment]
        )
        return AuthUserSchema(
            id=f"sso-{sso_user}",
            employee_no=sso_user,
            name=sso_name,
            role=role,
        )

    return DEMO_USERS["reviewer"]


def require_reviewer(user: AuthUserSchema = Depends(get_current_user)) -> AuthUserSchema:
    if user.role not in {"reviewer", "admin"}:
        raise HTTPException(status_code=403, detail="当前角色 (viewer) 仅具备只读权限，需要 reviewer 或 admin 权限")
    return user


def require_admin(user: AuthUserSchema = Depends(get_current_user)) -> AuthUserSchema:
    if user.role != "admin":
        raise HTTPException(status_code=403, detail="该操作需要 admin 管理员权限")
    return user
