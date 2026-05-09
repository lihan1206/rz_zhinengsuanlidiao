from sqlalchemy.orm import Session

from .models import ComputeNode, NodeStatus, TaskType


def select_best_node(db: Session, task_type: TaskType) -> ComputeNode | None:
    nodes = (
        db.query(ComputeNode)
        .filter(ComputeNode.status == NodeStatus.ACTIVE)
        .order_by(ComputeNode.created_at.asc())
        .all()
    )
    if task_type == TaskType.GPU:
        nodes = [node for node in nodes if node.gpu_count > 0]
    if not nodes:
        return None

    def score(node: ComputeNode) -> float:
        cpu_score = node.current_cpu_load / max(node.cpu_cores, 1)
        gpu_capacity = max(node.gpu_count, 1)
        gpu_score = node.current_gpu_load / gpu_capacity
        type_bias = gpu_score if task_type == TaskType.GPU else cpu_score
        mixed = (cpu_score * 0.6) + (gpu_score * 0.4)
        return mixed + type_bias

    return sorted(nodes, key=score)[0]

