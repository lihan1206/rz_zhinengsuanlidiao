from sqlalchemy import desc, func
from sqlalchemy.orm import Session

from .models import ComputeNode, ComputeTask, NodeStatus, Notification, TaskLog, TaskStatus
from .scheduler import select_best_node


def append_log(db: Session, task_id: int, level: str, message: str) -> None:
    db.add(TaskLog(task_id=task_id, level=level, message=message))


def create_failure_notification(db: Session, task_id: int, message: str) -> None:
    db.add(Notification(task_id=task_id, message=message))


def can_delete_node(db: Session, node_id: int) -> bool:
    running_count = (
        db.query(ComputeTask)
        .filter(
            ComputeTask.assigned_node_id == node_id,
            ComputeTask.status.in_([TaskStatus.QUEUED, TaskStatus.RUNNING]),
        )
        .count()
    )
    return running_count == 0


def dispatch_next_task(db: Session) -> bool:
    task = (
        db.query(ComputeTask)
        .filter(ComputeTask.status == TaskStatus.QUEUED)
        .order_by(desc(ComputeTask.priority), ComputeTask.created_at.asc())
        .first()
    )
    if not task:
        return False

    node = select_best_node(db, task.task_type)
    if not node:
        return False

    task.status = TaskStatus.RUNNING
    task.assigned_node_id = node.id
    append_log(db, task.id, "INFO", f"任务已分配到节点：{node.name}")

    if task.task_type.value == "GPU":
        node.current_gpu_load = min(100, node.current_gpu_load + 20)
    else:
        node.current_cpu_load = min(100, node.current_cpu_load + 15)

    db.commit()
    return True


def load_overview(db: Session) -> dict:
    notification_rows = (
        db.query(Notification).order_by(Notification.created_at.desc()).limit(10).all()
    )
    return {
        "queued_tasks": db.query(func.count(ComputeTask.id))
        .filter(ComputeTask.status == TaskStatus.QUEUED)
        .scalar(),
        "running_tasks": db.query(func.count(ComputeTask.id))
        .filter(ComputeTask.status == TaskStatus.RUNNING)
        .scalar(),
        "success_tasks": db.query(func.count(ComputeTask.id))
        .filter(ComputeTask.status == TaskStatus.SUCCESS)
        .scalar(),
        "failed_tasks": db.query(func.count(ComputeTask.id))
        .filter(ComputeTask.status == TaskStatus.FAILED)
        .scalar(),
        "active_nodes": db.query(func.count(ComputeNode.id))
        .filter(ComputeNode.status == NodeStatus.ACTIVE)
        .scalar(),
        "notifications": notification_rows,
    }


def update_node_status(db: Session, node_id: int, status: NodeStatus) -> ComputeNode:
    node = db.get(ComputeNode, node_id)
    if not node:
        raise ValueError("节点不存在")
    if status == NodeStatus.INACTIVE:
        has_active_tasks = (
            db.query(ComputeTask)
            .filter(
                ComputeTask.assigned_node_id == node_id,
                ComputeTask.status.in_([TaskStatus.QUEUED, TaskStatus.RUNNING]),
            )
            .count()
        )
        if has_active_tasks > 0:
            raise RuntimeError("节点仍有运行中的任务，无法停用")
    node.status = status
    db.commit()
    db.refresh(node)
    return node


def retry_task(db: Session, task_id: int) -> ComputeTask:
    task = db.get(ComputeTask, task_id)
    if not task:
        raise ValueError("任务不存在")
    if task.status != TaskStatus.FAILED:
        raise RuntimeError("仅失败任务可以重试")
    task.status = TaskStatus.QUEUED
    task.error_message = None
    task.started_at = None
    task.ended_at = None
    task.assigned_node_id = None
    append_log(db, task.id, "INFO", "任务已重试并重新入队")
    db.commit()
    db.refresh(task)
    return task


def load_insights(db: Session) -> dict:
    total_tasks = db.query(func.count(ComputeTask.id)).scalar() or 0
    success_tasks = (
        db.query(func.count(ComputeTask.id))
        .filter(ComputeTask.status == TaskStatus.SUCCESS)
        .scalar()
        or 0
    )
    finished_rows = (
        db.query(ComputeTask)
        .filter(ComputeTask.started_at.isnot(None), ComputeTask.ended_at.isnot(None))
        .all()
    )
    duration_list: list[float] = []
    for row in finished_rows:
        if row.started_at and row.ended_at:
            duration_list.append((row.ended_at - row.started_at).total_seconds())
    avg_duration = round(sum(duration_list) / len(duration_list), 2) if duration_list else 0.0

    busy_nodes = (
        db.query(func.count(ComputeNode.id))
        .filter(
            ComputeNode.status == NodeStatus.ACTIVE,
            (ComputeNode.current_cpu_load > 0) | (ComputeNode.current_gpu_load > 0),
        )
        .scalar()
        or 0
    )
    active_nodes = (
        db.query(func.count(ComputeNode.id))
        .filter(ComputeNode.status == NodeStatus.ACTIVE)
        .scalar()
        or 0
    )
    queued_tasks = (
        db.query(func.count(ComputeTask.id))
        .filter(ComputeTask.status == TaskStatus.QUEUED)
        .scalar()
        or 0
    )
    gpu_node_count = (
        db.query(func.count(ComputeNode.id))
        .filter(ComputeNode.gpu_count > 0, ComputeNode.status == NodeStatus.ACTIVE)
        .scalar()
        or 0
    )

    event_rows = (
        db.query(TaskLog, ComputeTask.name)
        .join(ComputeTask, ComputeTask.id == TaskLog.task_id)
        .order_by(TaskLog.created_at.desc())
        .limit(12)
        .all()
    )
    recent_events = [
        {
            "task_name": task_name,
            "level": log.level,
            "message": log.message,
            "created_at": log.created_at,
        }
        for log, task_name in event_rows
    ]

    return {
        "total_tasks": total_tasks,
        "success_rate": round((success_tasks / total_tasks) * 100, 2) if total_tasks else 0.0,
        "avg_duration_seconds": avg_duration,
        "busy_nodes": busy_nodes,
        "queue_pressure": round(queued_tasks / max(active_nodes, 1), 2),
        "gpu_node_count": gpu_node_count,
        "recent_events": recent_events,
    }
