import logging

from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session, joinedload

from .auth import create_access_token, get_current_user, verify_password
from .database import Base, engine, get_db
from .logging_conf import setup_logging
from .models import ComputeNode, ComputeTask, NodeStatus, TaskLog, User
from .schemas import (
    DashboardInsightOut,
    LoginRequest,
    LoginResponse,
    NodeCreate,
    NodeOut,
    NodeStatusUpdate,
    OverviewOut,
    TaskCreate,
    TaskLogOut,
    TaskOut,
)
from .seed import seed_initial_data
from .service import (
    append_log,
    can_delete_node,
    load_insights,
    load_overview,
    retry_task,
    update_node_status,
)

setup_logging()
logger = logging.getLogger("scheduler.api")

app = FastAPI(title="智能算力调度平台", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def startup_event() -> None:
    Base.metadata.create_all(bind=engine)
    with Session(bind=engine) as db:
        seed_initial_data(db)
    logger.info("服务启动完成，数据库和初始数据已就绪。")


@app.get("/api/health")
def health_check() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/nodes", response_model=list[NodeOut])
def list_nodes(
    _current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ComputeNode]:
    return db.query(ComputeNode).order_by(ComputeNode.created_at.asc()).all()


@app.post("/api/nodes", response_model=NodeOut)
def create_node(
    payload: NodeCreate,
    _current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ComputeNode:
    node = ComputeNode(
        name=payload.name,
        host=payload.host,
        cpu_cores=payload.cpu_cores,
        gpu_count=payload.gpu_count,
        memory_gb=payload.memory_gb,
        status=NodeStatus.ACTIVE,
    )
    db.add(node)
    db.commit()
    db.refresh(node)
    return node


@app.delete("/api/nodes/{node_id}")
def delete_node(
    node_id: int,
    _current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    node = db.get(ComputeNode, node_id)
    if not node:
        raise HTTPException(status_code=404, detail="节点不存在")
    if not can_delete_node(db, node_id):
        raise HTTPException(status_code=400, detail="节点仍有关联中的任务，暂不能删除")
    db.delete(node)
    db.commit()
    return {"message": "节点已删除"}


@app.patch("/api/nodes/{node_id}/status", response_model=NodeOut)
def patch_node_status(
    node_id: int,
    payload: NodeStatusUpdate,
    _current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ComputeNode:
    try:
        return update_node_status(db, node_id, payload.status)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/tasks", response_model=list[TaskOut])
def list_tasks(
    _current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[TaskOut]:
    rows = (
        db.query(ComputeTask)
        .options(joinedload(ComputeTask.assigned_node))
        .order_by(ComputeTask.created_at.desc())
        .all()
    )
    return [
        TaskOut(
            id=row.id,
            name=row.name,
            task_type=row.task_type,
            parameters=row.parameters,
            priority=row.priority,
            timeout_seconds=row.timeout_seconds,
            status=row.status,
            assigned_node_id=row.assigned_node_id,
            assigned_node_name=row.assigned_node.name if row.assigned_node else None,
            started_at=row.started_at,
            ended_at=row.ended_at,
            error_message=row.error_message,
            created_at=row.created_at,
            updated_at=row.updated_at,
        )
        for row in rows
    ]


@app.post("/api/tasks", response_model=TaskOut)
def create_task(
    payload: TaskCreate,
    _current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TaskOut:
    task = ComputeTask(
        name=payload.name,
        task_type=payload.task_type,
        parameters=payload.parameters,
        priority=payload.priority,
        timeout_seconds=payload.timeout_seconds,
    )
    db.add(task)
    db.flush()
    append_log(db, task.id, "INFO", "任务已创建，等待调度器分配节点")
    db.commit()
    db.refresh(task)
    return TaskOut(
        id=task.id,
        name=task.name,
        task_type=task.task_type,
        parameters=task.parameters,
        priority=task.priority,
        timeout_seconds=task.timeout_seconds,
        status=task.status,
        assigned_node_id=task.assigned_node_id,
        assigned_node_name=None,
        started_at=task.started_at,
        ended_at=task.ended_at,
        error_message=task.error_message,
        created_at=task.created_at,
        updated_at=task.updated_at,
    )


@app.get("/api/tasks/{task_id}/logs", response_model=list[TaskLogOut])
def get_task_logs(
    task_id: int,
    _current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[TaskLog]:
    return (
        db.query(TaskLog)
        .filter(TaskLog.task_id == task_id)
        .order_by(TaskLog.created_at.desc())
        .all()
    )


@app.get("/api/overview", response_model=OverviewOut)
def get_overview(
    _current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return load_overview(db)


@app.get("/api/insights", response_model=DashboardInsightOut)
def get_insights(
    _current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return load_insights(db)


@app.post("/api/tasks/{task_id}/retry", response_model=TaskOut)
def retry_failed_task(
    task_id: int,
    _current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TaskOut:
    try:
        task = retry_task(db, task_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return TaskOut(
        id=task.id,
        name=task.name,
        task_type=task.task_type,
        parameters=task.parameters,
        priority=task.priority,
        timeout_seconds=task.timeout_seconds,
        status=task.status,
        assigned_node_id=task.assigned_node_id,
        assigned_node_name=None,
        started_at=task.started_at,
        ended_at=task.ended_at,
        error_message=task.error_message,
        created_at=task.created_at,
        updated_at=task.updated_at,
    )


@app.post("/api/auth/login", response_model=LoginResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)) -> LoginResponse:
    user = db.query(User).filter(User.username == payload.username).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="用户名或密码错误")

    token = create_access_token(db, user.id)
    return LoginResponse(
        token=token.token,
        username=user.username,
        role=user.role,
        expires_at=token.expires_at,
    )
