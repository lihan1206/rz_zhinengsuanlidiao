import logging
import time
from datetime import datetime

from sqlalchemy.orm import Session

from .database import Base, SessionLocal, engine
from .logging_conf import setup_logging
from .models import ComputeNode, ComputeTask, TaskStatus
from .seed import seed_initial_data
from .service import append_log, create_failure_notification, dispatch_next_task

setup_logging()
logger = logging.getLogger("scheduler.worker")


def _finalize_task(task_id: int, success: bool, error_message: str | None = None) -> None:
    with SessionLocal() as db:
        task = db.get(ComputeTask, task_id)
        if not task:
            return
        node = db.get(ComputeNode, task.assigned_node_id) if task.assigned_node_id else None

        task.ended_at = datetime.utcnow()
        if success:
            task.status = TaskStatus.SUCCESS
            append_log(db, task.id, "INFO", "任务执行完成")
        else:
            task.status = TaskStatus.FAILED
            task.error_message = error_message or "任务执行失败"
            append_log(db, task.id, "ERROR", f"任务失败：{task.error_message}")
            create_failure_notification(db, task.id, f"任务【{task.name}】失败：{task.error_message}")

        if node:
            if task.task_type.value == "GPU":
                node.current_gpu_load = max(0, node.current_gpu_load - 20)
            else:
                node.current_cpu_load = max(0, node.current_cpu_load - 15)

        db.commit()


def _execute_running_tasks() -> None:
    with SessionLocal() as db:
        running_tasks = (
            db.query(ComputeTask)
            .filter(ComputeTask.status == TaskStatus.RUNNING)
            .order_by(ComputeTask.updated_at.asc())
            .all()
        )
        for task in running_tasks:
            params = task.parameters or {}
            duration = int(params.get("duration_seconds", 5))
            force_fail = bool(params.get("force_fail", False))

            if not task.started_at:
                task.started_at = datetime.utcnow()
                append_log(db, task.id, "INFO", "任务开始执行")
                db.commit()
                continue

            elapsed = int((datetime.utcnow() - task.started_at).total_seconds())
            if elapsed < min(duration, task.timeout_seconds):
                continue

            if duration > task.timeout_seconds:
                _finalize_task(task.id, False, "任务执行超时")
            elif force_fail:
                _finalize_task(task.id, False, "任务参数触发失败")
            else:
                _finalize_task(task.id, True)


def run() -> None:
    Base.metadata.create_all(bind=engine)
    with Session(bind=engine) as seed_db:
        seed_initial_data(seed_db)
    logger.info("调度工作进程已启动。")

    while True:
        try:
            with SessionLocal() as db:
                dispatched = dispatch_next_task(db)
                if dispatched:
                    logger.info("发现排队任务，已完成分配。")
            _execute_running_tasks()
        except Exception as exc:  # noqa: BLE001
            logger.exception("调度循环发生异常：%s", exc)
        time.sleep(2)


if __name__ == "__main__":
    run()

