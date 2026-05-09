from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator

from .models import NodeStatus, TaskStatus, TaskType


class NodeCreate(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    host: str = Field(min_length=3, max_length=100)
    cpu_cores: int = Field(ge=1, le=512)
    gpu_count: int = Field(ge=0, le=64)
    memory_gb: int = Field(ge=1, le=4096)


class NodeStatusUpdate(BaseModel):
    status: NodeStatus


class NodeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    host: str
    cpu_cores: int
    gpu_count: int
    memory_gb: int
    current_cpu_load: int
    current_gpu_load: int
    status: NodeStatus
    created_at: datetime
    updated_at: datetime


class TaskCreate(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    task_type: TaskType
    parameters: dict[str, Any] = Field(default_factory=dict)
    priority: int = Field(ge=1, le=10, default=3)
    timeout_seconds: int = Field(ge=5, le=3600, default=60)

    @field_validator("parameters")
    @classmethod
    def validate_parameters(cls, value: dict[str, Any]) -> dict[str, Any]:
        if "duration_seconds" in value:
            duration = value["duration_seconds"]
            if not isinstance(duration, int) or duration <= 0:
                raise ValueError("duration_seconds 必须为正整数")
        return value


class TaskOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    task_type: TaskType
    parameters: dict[str, Any]
    priority: int
    timeout_seconds: int
    status: TaskStatus
    assigned_node_id: int | None
    assigned_node_name: str | None = None
    started_at: datetime | None
    ended_at: datetime | None
    error_message: str | None
    created_at: datetime
    updated_at: datetime


class TaskLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    level: str
    message: str
    created_at: datetime


class NotificationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    task_id: int
    channel: str
    message: str
    created_at: datetime


class OverviewOut(BaseModel):
    queued_tasks: int
    running_tasks: int
    success_tasks: int
    failed_tasks: int
    active_nodes: int
    notifications: list[NotificationOut]


class LoginRequest(BaseModel):
    username: str = Field(min_length=3, max_length=60)
    password: str = Field(min_length=6, max_length=60)


class LoginResponse(BaseModel):
    token: str
    username: str
    role: str
    expires_at: datetime


class DashboardEventOut(BaseModel):
    task_name: str
    level: str
    message: str
    created_at: datetime


class DashboardInsightOut(BaseModel):
    total_tasks: int
    success_rate: float
    avg_duration_seconds: float
    busy_nodes: int
    queue_pressure: float
    gpu_node_count: int
    recent_events: list[DashboardEventOut]
