from sqlalchemy.orm import Session

from .auth import hash_password
from .models import ComputeNode, ComputeTask, TaskStatus, TaskType
from .models import User


def seed_initial_data(db: Session) -> None:
    if db.query(User).count() == 0:
        db.add(
            User(
                username="admin",
                password_hash=hash_password("123456"),
                role="admin",
            )
        )

    if db.query(ComputeNode).count() == 0:
        db.add_all(
            [
                ComputeNode(
                    name="上海-CPU-01",
                    host="10.10.1.10",
                    cpu_cores=32,
                    gpu_count=0,
                    memory_gb=128,
                ),
                ComputeNode(
                    name="上海-GPU-01",
                    host="10.10.1.20",
                    cpu_cores=48,
                    gpu_count=4,
                    memory_gb=256,
                ),
                ComputeNode(
                    name="杭州-GPU-02",
                    host="10.10.2.15",
                    cpu_cores=64,
                    gpu_count=8,
                    memory_gb=512,
                ),
            ]
        )

    if db.query(ComputeTask).count() == 0:
        db.add_all(
            [
                ComputeTask(
                    name="图像训练任务A",
                    task_type=TaskType.GPU,
                    parameters={"duration_seconds": 10},
                    priority=9,
                    timeout_seconds=60,
                    status=TaskStatus.QUEUED,
                ),
                ComputeTask(
                    name="报表聚合任务B",
                    task_type=TaskType.CPU,
                    parameters={"duration_seconds": 6},
                    priority=6,
                    timeout_seconds=45,
                    status=TaskStatus.QUEUED,
                ),
            ]
        )

    db.commit()
