# 智能算力调度平台

## 🛠 技术栈
- Frontend: React + TypeScript + Ant Design + Vite
- Backend: FastAPI + SQLAlchemy
- Database: PostgreSQL

## 🚀 启动指南 (How to Run)
1. 确保 Docker Desktop 已启动。
2. 在根目录执行：`docker compose up --build`
3. 等待容器启动完成。

## 🔗 服务地址 (Services)
- Frontend: http://localhost:3207
- Backend Swagger: http://localhost:8207/docs
- Database: localhost:5432 (user: scheduler / pass: scheduler)

## 🧪 测试说明
- 系统首次启动会自动初始化节点与任务数据。
- 页面可直接查看任务调度、任务状态、失败通知与任务日志。
