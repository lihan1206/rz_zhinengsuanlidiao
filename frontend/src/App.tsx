import {
  CheckCircleOutlined,
  DeleteOutlined,
  LockOutlined,
  LogoutOutlined,
  PlusOutlined,
  ReloadOutlined,
  RobotOutlined,
  SyncOutlined,
  UserOutlined,
  WarningOutlined
} from "@ant-design/icons";
import {
  Button,
  Card,
  Col,
  Drawer,
  Empty,
  Form,
  Input,
  InputNumber,
  Layout,
  List,
  Modal,
  Progress,
  Radio,
  Row,
  Segmented,
  Skeleton,
  Space,
  Spin,
  Statistic,
  Switch,
  Table,
  Tag,
  Typography,
  message
} from "antd";
import dayjs from "dayjs";
import { useEffect, useMemo, useState } from "react";
import { z } from "zod";
import type { ColumnsType } from "antd/es/table";
import {
  clearAuthToken,
  client,
  getStoredToken,
  setAuthToken,
  type InsightData,
  type LoginResponse,
  type NodeItem,
  type Overview,
  type TaskItem,
  type TaskLogItem
} from "./api/client";

const { Header, Content, Footer } = Layout;
const { Title, Text } = Typography;

type TaskStatusFilter = "ALL" | "QUEUED" | "RUNNING" | "SUCCESS" | "FAILED";
type TaskTypeFilter = "ALL" | "CPU" | "GPU";

const nodeSchema = z.object({
  name: z.string().min(2, "节点名称至少 2 个字"),
  host: z.string().min(3, "主机地址至少 3 个字符"),
  cpu_cores: z.number().min(1, "CPU 核心数至少为 1"),
  gpu_count: z.number().min(0, "GPU 数量不能为负数"),
  memory_gb: z.number().min(1, "内存至少为 1 GB")
});

const taskSchema = z.object({
  name: z.string().min(2, "任务名称至少 2 个字"),
  task_type: z.enum(["CPU", "GPU"]),
  priority: z.number().min(1).max(10),
  timeout_seconds: z.number().min(5).max(3600),
  duration_seconds: z.number().min(1),
  force_fail: z.boolean()
});

const loginSchema = z.object({
  username: z.string().min(3, "用户名至少 3 位"),
  password: z.string().min(6, "密码至少 6 位")
});

const statusMeta: Record<TaskItem["status"], { color: string; label: string }> = {
  QUEUED: { color: "gold", label: "排队中" },
  RUNNING: { color: "processing", label: "运行中" },
  SUCCESS: { color: "success", label: "成功" },
  FAILED: { color: "error", label: "失败" }
};

function App() {
  const [authed, setAuthed] = useState(Boolean(getStoredToken()));
  const [loginLoading, setLoginLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [insights, setInsights] = useState<InsightData | null>(null);
  const [nodes, setNodes] = useState<NodeItem[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [taskLogs, setTaskLogs] = useState<TaskLogItem[]>([]);

  const [nodeKeyword, setNodeKeyword] = useState("");
  const [taskKeyword, setTaskKeyword] = useState("");
  const [taskStatusFilter, setTaskStatusFilter] = useState<TaskStatusFilter>("ALL");
  const [taskTypeFilter, setTaskTypeFilter] = useState<TaskTypeFilter>("ALL");

  const [openNodeModal, setOpenNodeModal] = useState(false);
  const [openTaskModal, setOpenTaskModal] = useState(false);
  const [openLogsModal, setOpenLogsModal] = useState(false);
  const [openNodeDrawer, setOpenNodeDrawer] = useState(false);
  const [currentTaskName, setCurrentTaskName] = useState("");
  const [selectedNode, setSelectedNode] = useState<NodeItem | null>(null);

  const [nodeForm] = Form.useForm();
  const [taskForm] = Form.useForm();
  const [loginForm] = Form.useForm();

  const handleUnauthorized = () => {
    clearAuthToken();
    setAuthed(false);
    setOverview(null);
    setInsights(null);
    message.warning("登录已失效，请重新登录");
  };

  const fetchAll = async (silent = false) => {
    try {
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      const [overviewRes, nodesRes, tasksRes, insightsRes] = await Promise.all([
        client.get<Overview>("/overview"),
        client.get<NodeItem[]>("/nodes"),
        client.get<TaskItem[]>("/tasks"),
        client.get<InsightData>("/insights")
      ]);
      setOverview(overviewRes.data);
      setNodes(nodesRes.data);
      setTasks(tasksRes.data);
      setInsights(insightsRes.data);
    } catch (error: unknown) {
      const err = error as { response?: { status?: number } };
      if (err.response?.status === 401) {
        handleUnauthorized();
        return;
      }
      message.error("加载数据失败，请稍后重试。");
      throw error;
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (!authed) {
      setLoading(false);
      return;
    }
    fetchAll().catch(() => undefined);
    const timer = window.setInterval(() => {
      fetchAll(true).catch(() => undefined);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [authed]);

  const filteredNodes = useMemo(() => {
    return nodes.filter((node) => {
      if (!nodeKeyword.trim()) return true;
      const key = nodeKeyword.trim().toLowerCase();
      return node.name.toLowerCase().includes(key) || node.host.toLowerCase().includes(key);
    });
  }, [nodes, nodeKeyword]);

  const filteredTasks = useMemo(() => {
    return tasks.filter((task) => {
      if (taskStatusFilter !== "ALL" && task.status !== taskStatusFilter) return false;
      if (taskTypeFilter !== "ALL" && task.task_type !== taskTypeFilter) return false;
      if (taskKeyword.trim()) {
        const key = taskKeyword.trim().toLowerCase();
        const text = `${task.name} ${task.assigned_node_name || ""}`.toLowerCase();
        if (!text.includes(key)) return false;
      }
      return true;
    });
  }, [tasks, taskStatusFilter, taskTypeFilter, taskKeyword]);

  const openNodeDetail = (node: NodeItem) => {
    setSelectedNode(node);
    setOpenNodeDrawer(true);
  };

  const changeNodeStatus = async (node: NodeItem, status: "ACTIVE" | "INACTIVE") => {
    try {
      await client.patch(`/nodes/${node.id}/status`, { status });
      message.success(status === "ACTIVE" ? "节点已启用" : "节点已停用");
      await fetchAll(true);
    } catch (error: unknown) {
      const err = error as { response?: { status?: number; data?: { detail?: string } } };
      if (err.response?.status === 401) {
        handleUnauthorized();
        return;
      }
      message.error(err.response?.data?.detail ?? "状态更新失败");
    }
  };

  const retryFailedTask = async (taskId: number) => {
    try {
      await client.post(`/tasks/${taskId}/retry`);
      message.success("任务已重新入队");
      await fetchAll(true);
    } catch (error: unknown) {
      const err = error as { response?: { status?: number; data?: { detail?: string } } };
      if (err.response?.status === 401) {
        handleUnauthorized();
        return;
      }
      message.error(err.response?.data?.detail ?? "重试失败");
    }
  };

  const loadTaskLogs = async (taskId: number, taskName: string) => {
    try {
      const res = await client.get<TaskLogItem[]>(`/tasks/${taskId}/logs`);
      setTaskLogs(res.data);
      setCurrentTaskName(taskName);
      setOpenLogsModal(true);
    } catch (error: unknown) {
      const err = error as { response?: { status?: number } };
      if (err.response?.status === 401) {
        handleUnauthorized();
        return;
      }
      message.error("日志加载失败");
    }
  };

  const nodeColumns: ColumnsType<NodeItem> = [
    {
      title: "节点",
      dataIndex: "name",
      key: "name",
      render: (_, row) => (
        <Space direction="vertical" size={0}>
          <Button type="link" style={{ padding: 0, fontWeight: 600 }} onClick={() => openNodeDetail(row)}>
            {row.name}
          </Button>
          <Text type="secondary" style={{ fontSize: 12 }}>{row.host}</Text>
        </Space>
      )
    },
    { title: "CPU", dataIndex: "cpu_cores", key: "cpu_cores", width: 72 },
    { title: "GPU", dataIndex: "gpu_count", key: "gpu_count", width: 72 },
    { title: "内存", dataIndex: "memory_gb", key: "memory_gb", render: (v) => `${v} GB`, width: 92 },
    {
      title: "CPU负载",
      key: "current_cpu_load",
      render: (_, row) => <Progress percent={row.current_cpu_load} size="small" strokeColor="#3f87ff" />
    },
    {
      title: "GPU负载",
      key: "current_gpu_load",
      render: (_, row) => <Progress percent={row.current_gpu_load} size="small" strokeColor="#5d52ff" />
    },
    {
      title: "状态",
      key: "status",
      width: 96,
      render: (_, row) => (
        <Tag color={row.status === "ACTIVE" ? "success" : "default"}>
          {row.status === "ACTIVE" ? "在线" : "停用"}
        </Tag>
      )
    },
    {
      title: "操作",
      key: "action",
      width: 220,
      render: (_, row) => (
        <Space>
          {row.status === "ACTIVE" ? (
            <Button size="small" onClick={() => changeNodeStatus(row, "INACTIVE")}>停用</Button>
          ) : (
            <Button size="small" type="primary" ghost onClick={() => changeNodeStatus(row, "ACTIVE")}>启用</Button>
          )}
          <Button
            danger
            size="small"
            icon={<DeleteOutlined />}
            onClick={() => {
              Modal.confirm({
                title: "删除节点确认",
                content: `确认删除节点「${row.name}」吗？删除后无法恢复。`,
                okText: "确认删除",
                okButtonProps: { danger: true },
                cancelText: "取消",
                onOk: async () => {
                  try {
                    await client.delete(`/nodes/${row.id}`);
                    message.success("节点删除成功");
                    await fetchAll(true);
                  } catch (error: unknown) {
                    const err = error as { response?: { status?: number; data?: { detail?: string } } };
                    if (err.response?.status === 401) {
                      handleUnauthorized();
                      return;
                    }
                    message.error(err.response?.data?.detail ?? "删除失败");
                  }
                }
              });
            }}
          >
            删除
          </Button>
        </Space>
      )
    }
  ];

  const taskColumns: ColumnsType<TaskItem> = [
    { title: "任务名称", dataIndex: "name", key: "name" },
    {
      title: "类型",
      dataIndex: "task_type",
      key: "task_type",
      width: 88,
      render: (value: string) => <Tag color={value === "GPU" ? "geekblue" : "cyan"}>{value}</Tag>
    },
    { title: "优先级", dataIndex: "priority", key: "priority", width: 90 },
    {
      title: "状态",
      dataIndex: "status",
      key: "status",
      width: 100,
      render: (value: TaskItem["status"]) => <Tag color={statusMeta[value].color}>{statusMeta[value].label}</Tag>
    },
    {
      title: "调度节点",
      dataIndex: "assigned_node_name",
      key: "assigned_node_name",
      render: (value: string | null) => value || "待分配"
    },
    {
      title: "耗时",
      key: "cost",
      width: 120,
      render: (_, row) => {
        if (!row.started_at || !row.ended_at) return "-";
        const diff = dayjs(row.ended_at).diff(dayjs(row.started_at), "second");
        return `${diff} 秒`;
      }
    },
    {
      title: "操作",
      key: "action",
      width: 190,
      render: (_, row) => (
        <Space>
          <Button size="small" onClick={() => loadTaskLogs(row.id, row.name)}>
            日志
          </Button>
          {row.status === "FAILED" ? (
            <Button size="small" type="primary" danger ghost onClick={() => retryFailedTask(row.id)}>
              重试
            </Button>
          ) : null}
        </Space>
      )
    }
  ];

  const submitNode = async () => {
    try {
      const values = await nodeForm.validateFields();
      const parsed = nodeSchema.parse(values);
      await client.post("/nodes", parsed);
      message.success("节点创建成功");
      setOpenNodeModal(false);
      nodeForm.resetFields();
      await fetchAll(true);
    } catch (error) {
      if (error instanceof z.ZodError) {
        message.error(error.errors[0]?.message ?? "输入参数不合法");
      }
    }
  };

  const submitTask = async () => {
    try {
      const values = await taskForm.validateFields();
      const parsed = taskSchema.parse({
        ...values,
        force_fail: Boolean(values.force_fail)
      });
      await client.post("/tasks", {
        name: parsed.name,
        task_type: parsed.task_type,
        priority: parsed.priority,
        timeout_seconds: parsed.timeout_seconds,
        parameters: {
          duration_seconds: parsed.duration_seconds,
          force_fail: parsed.force_fail
        }
      });
      message.success("任务已提交，等待调度");
      setOpenTaskModal(false);
      taskForm.resetFields();
      await fetchAll(true);
    } catch (error) {
      if (error instanceof z.ZodError) {
        message.error(error.errors[0]?.message ?? "输入参数不合法");
      }
    }
  };

  const submitLogin = async () => {
    try {
      const values = await loginForm.validateFields();
      const parsed = loginSchema.parse(values);
      setLoginLoading(true);
      const res = await client.post<LoginResponse>("/auth/login", parsed);
      setAuthToken(res.data.token);
      setAuthed(true);
      message.success(`欢迎回来，${res.data.username}`);
    } catch (error: unknown) {
      if (error instanceof z.ZodError) {
        message.error(error.errors[0]?.message ?? "输入参数不合法");
      } else {
        const err = error as { response?: { data?: { detail?: string } } };
        message.error(err.response?.data?.detail ?? "登录失败");
      }
    } finally {
      setLoginLoading(false);
    }
  };

  if (!authed) {
    return (
      <Layout className="login-page-shell">
        <main className="login-main">
          <Card className="login-card" bordered={false}>
            <Text className="badge-text">算力编排平台</Text>
            <Title level={2} style={{ margin: "10px 0 6px" }}>欢迎登录调度中枢</Title>
            <Text type="secondary">支持节点管理、智能调度、故障重试与全链路监控</Text>
            <Form form={loginForm} layout="vertical" style={{ marginTop: 22 }}>
              <Form.Item label="用户名" name="username" rules={[{ required: true, message: "请输入用户名" }]}>
                <Input prefix={<UserOutlined />} placeholder="请输入用户名" autoComplete="username" />
              </Form.Item>
              <Form.Item label="密码" name="password" rules={[{ required: true, message: "请输入密码" }]}>
                <Input.Password prefix={<LockOutlined />} placeholder="请输入密码" autoComplete="current-password" />
              </Form.Item>
              <Button type="primary" block loading={loginLoading} onClick={submitLogin}>
                登录系统
              </Button>
            </Form>
                      </Card>
        </main>
      </Layout>
    );
  }

  if (loading || !overview || !insights) {
    return (
      <div className="page-shell">
        <Card>
          <Skeleton active paragraph={{ rows: 10 }} />
        </Card>
      </div>
    );
  }

  const kpiCards = [
    { title: "总任务量", value: insights.total_tasks, suffix: "个", color: "#3f87ff", icon: <RobotOutlined /> },
    { title: "成功率", value: insights.success_rate, suffix: "%", color: "#1fbe8a", icon: <CheckCircleOutlined /> },
    { title: "平均耗时", value: insights.avg_duration_seconds, suffix: "秒", color: "#6d5bff", icon: <SyncOutlined spin /> },
    { title: "队列压力", value: insights.queue_pressure, suffix: "x", color: "#fa8c16", icon: <WarningOutlined /> }
  ];

  return (
    <Layout className="page-shell">
      <header>
        <Header className="top-header">
          <div>
            <Text className="badge-text">实时调度舱</Text>
            <Title level={3} style={{ margin: "10px 0 0", color: "#0b2a4a" }}>智能算力调度平台</Title>
            <Text type="secondary">任务、节点、负载与风险在一屏联动</Text>
          </div>
          <Space className="sidebar-actions">
            <Button icon={<ReloadOutlined />} loading={refreshing} onClick={() => fetchAll(true)}>刷新数据</Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setOpenNodeModal(true)}>新增节点</Button>
            <Button type="primary" ghost icon={<PlusOutlined />} onClick={() => setOpenTaskModal(true)}>提交任务</Button>
            <Button danger icon={<LogoutOutlined />} onClick={handleUnauthorized}>退出登录</Button>
          </Space>
          <Card size="small" className="sidebar-metrics">
            <Space direction="vertical" size={6} style={{ width: "100%" }}>
              <Text type="secondary">活跃节点</Text>
              <Text strong>{overview.active_nodes} 台</Text>
              <Text type="secondary">GPU在线节点</Text>
              <Text strong>{insights.gpu_node_count} 台</Text>
              <Text type="secondary">繁忙节点</Text>
              <Text strong>{insights.busy_nodes} 台</Text>
            </Space>
          </Card>
        </Header>
      </header>

      <main>
        <Content className="content-area">
          <section>
            <Card className="control-banner" bordered={false}>
              <Row gutter={[16, 16]} align="middle">
                <Col xs={24} md={14}>
                  <Title level={4} style={{ margin: 0 }}>调度指挥面板</Title>
                  <Text type="secondary">{`当前时间：${dayjs().format("YYYY-MM-DD HH:mm:ss")}（自动每5秒刷新）`}</Text>
                </Col>
                <Col xs={24} md={10}>
                  <Space style={{ width: "100%", justifyContent: "flex-end" }}>
                    <Tag color="processing">排队 {overview.queued_tasks}</Tag>
                    <Tag color="warning">运行 {overview.running_tasks}</Tag>
                    <Tag color="success">成功 {overview.success_tasks}</Tag>
                    <Tag color="error">失败 {overview.failed_tasks}</Tag>
                  </Space>
                </Col>
              </Row>
            </Card>
          </section>

          <section style={{ marginTop: 16 }}>
            <Row gutter={[16, 16]}>
              {kpiCards.map((item) => (
                <Col key={item.title} xs={24} sm={12} lg={6}>
                  <Card className="stat-card stat-card-strong" bordered={false}>
                    <Space align="start" style={{ width: "100%", justifyContent: "space-between" }}>
                      <div>
                        <Text type="secondary">{item.title}</Text>
                        <div className="kpi-line">
                          <span style={{ fontSize: 34, fontWeight: 700 }}>{item.value}</span>
                          <Text type="secondary">{item.suffix}</Text>
                        </div>
                      </div>
                      <span className="kpi-icon" style={{ color: item.color }}>{item.icon}</span>
                    </Space>
                  </Card>
                </Col>
              ))}
            </Row>
          </section>

          <section style={{ marginTop: 18 }}>
            <Row gutter={[16, 16]}>
              <Col xs={24} xl={16}>
                <Card title="节点资源池" className="data-card" extra={<Input allowClear placeholder="搜索节点名/IP" value={nodeKeyword} onChange={(e) => setNodeKeyword(e.target.value)} style={{ width: 220 }} />}>
                  <Table rowKey="id" columns={nodeColumns} dataSource={filteredNodes} pagination={{ pageSize: 6 }} />
                </Card>
              </Col>
              <Col xs={24} xl={8}>
                <Card title="调度事件流" className="data-card" style={{ minHeight: 420 }}>
                  {insights.recent_events.length === 0 ? (
                    <Empty description="暂无调度事件" />
                  ) : (
                    <List
                      dataSource={insights.recent_events}
                      renderItem={(event) => (
                        <List.Item>
                          <List.Item.Meta
                            title={
                              <Space>
                                <Tag color={event.level === "ERROR" ? "error" : "blue"}>{event.level}</Tag>
                                <Text strong>{event.task_name}</Text>
                              </Space>
                            }
                            description={
                              <Space direction="vertical" size={0}>
                                <Text>{event.message}</Text>
                                <Text type="secondary">{dayjs(event.created_at).format("MM-DD HH:mm:ss")}</Text>
                              </Space>
                            }
                          />
                        </List.Item>
                      )}
                    />
                  )}
                </Card>
              </Col>
            </Row>
          </section>

          <section style={{ marginTop: 18 }}>
            <Card
              title="任务执行面板"
              className="data-card"
              extra={
                <Space wrap>
                  <Input allowClear placeholder="搜索任务/节点" value={taskKeyword} onChange={(e) => setTaskKeyword(e.target.value)} style={{ width: 180 }} />
                  <Segmented
                    value={taskStatusFilter}
                    onChange={(v) => setTaskStatusFilter(v as TaskStatusFilter)}
                    options={[
                      { label: "全部", value: "ALL" },
                      { label: "排队", value: "QUEUED" },
                      { label: "运行", value: "RUNNING" },
                      { label: "成功", value: "SUCCESS" },
                      { label: "失败", value: "FAILED" }
                    ]}
                  />
                  <Segmented
                    value={taskTypeFilter}
                    onChange={(v) => setTaskTypeFilter(v as TaskTypeFilter)}
                    options={[
                      { label: "全部类型", value: "ALL" },
                      { label: "CPU", value: "CPU" },
                      { label: "GPU", value: "GPU" }
                    ]}
                  />
                </Space>
              }
            >
              <Table rowKey="id" columns={taskColumns} dataSource={filteredTasks} pagination={{ pageSize: 8 }} />
            </Card>
          </section>

          <section style={{ marginTop: 18 }}>
            <Card title="风险与通知" className="data-card">
              <Row gutter={[16, 16]}>
                <Col xs={24} md={8}>
                  <Statistic title="失败任务" value={overview.failed_tasks} prefix={<WarningOutlined />} valueStyle={{ color: "#ff4d4f" }} />
                </Col>
                <Col xs={24} md={8}>
                  <Statistic title="排队任务" value={overview.queued_tasks} prefix={<SyncOutlined spin={overview.queued_tasks > 0} />} />
                </Col>
                <Col xs={24} md={8}>
                  <Statistic title="成功任务" value={overview.success_tasks} prefix={<CheckCircleOutlined />} valueStyle={{ color: "#1fbe8a" }} />
                </Col>
              </Row>
              <List
                style={{ marginTop: 14 }}
                dataSource={overview.notifications}
                locale={{ emptyText: "当前没有失败通知" }}
                renderItem={(item) => (
                  <List.Item>
                    <List.Item.Meta
                      title={<Text strong>{item.message}</Text>}
                      description={`${item.channel} · ${dayjs(item.created_at).format("YYYY-MM-DD HH:mm:ss")}`}
                    />
                  </List.Item>
                )}
              />
            </Card>
          </section>
        </Content>
      </main>

      <footer>
        <Footer className="app-footer" style={{ textAlign: "center", color: "#50607a" }}>
          智能算力调度平台 · 实时调度控制台 · 非Mock真实数据
        </Footer>
      </footer>

      <Modal title="新增计算节点" open={openNodeModal} onCancel={() => setOpenNodeModal(false)} onOk={submitNode} okText="创建节点" cancelText="取消">
        <Form form={nodeForm} layout="vertical">
          <Form.Item label="节点名称" name="name" rules={[{ required: true, message: "请输入节点名称" }]}>
            <Input placeholder="例如：上海-GPU-03" />
          </Form.Item>
          <Form.Item label="主机地址" name="host" rules={[{ required: true, message: "请输入主机地址" }]}>
            <Input placeholder="例如：10.10.3.21" />
          </Form.Item>
          <Form.Item label="CPU 核心数" name="cpu_cores" rules={[{ required: true }]}>
            <InputNumber min={1} style={{ width: "100%" }} />
          </Form.Item>
          <Form.Item label="GPU 数量" name="gpu_count" initialValue={0} rules={[{ required: true }]}>
            <InputNumber min={0} style={{ width: "100%" }} />
          </Form.Item>
          <Form.Item label="内存 (GB)" name="memory_gb" rules={[{ required: true }]}>
            <InputNumber min={1} style={{ width: "100%" }} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal title="提交计算任务" open={openTaskModal} onCancel={() => setOpenTaskModal(false)} onOk={submitTask} okText="提交任务" cancelText="取消">
        <Form form={taskForm} layout="vertical" initialValues={{ task_type: "CPU", priority: 5, timeout_seconds: 60, duration_seconds: 10, force_fail: false }}>
          <Form.Item label="任务名称" name="name" rules={[{ required: true, message: "请输入任务名称" }]}>
            <Input placeholder="例如：模型训练任务C" />
          </Form.Item>
          <Form.Item label="任务类型" name="task_type" rules={[{ required: true }]}>
            <Radio.Group options={[{ value: "CPU", label: "CPU" }, { value: "GPU", label: "GPU" }]} optionType="button" buttonStyle="solid" />
          </Form.Item>
          <Form.Item label="优先级（1-10）" name="priority" rules={[{ required: true }]}>
            <InputNumber min={1} max={10} style={{ width: "100%" }} />
          </Form.Item>
          <Form.Item label="超时时间（秒）" name="timeout_seconds" rules={[{ required: true }]}>
            <InputNumber min={5} max={3600} style={{ width: "100%" }} />
          </Form.Item>
          <Form.Item label="预计耗时（秒）" name="duration_seconds" rules={[{ required: true }]}>
            <InputNumber min={1} max={3600} style={{ width: "100%" }} />
          </Form.Item>
          <Form.Item label="强制触发失败（用于验证失败通知）" name="force_fail" valuePropName="checked">
            <Switch checkedChildren="是" unCheckedChildren="否" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal title={`任务日志：${currentTaskName}`} open={openLogsModal} onCancel={() => setOpenLogsModal(false)} footer={null}>
        <List
          size="small"
          dataSource={taskLogs}
          locale={{ emptyText: "暂无日志" }}
          renderItem={(item) => (
            <List.Item>
              <Space direction="vertical" size={0}>
                <Tag color={item.level === "ERROR" ? "error" : "blue"}>{item.level}</Tag>
                <Text>{item.message}</Text>
                <Text type="secondary">{dayjs(item.created_at).format("YYYY-MM-DD HH:mm:ss")}</Text>
              </Space>
            </List.Item>
          )}
        />
      </Modal>

      <Drawer open={openNodeDrawer} width={380} title={selectedNode ? `节点详情 · ${selectedNode.name}` : "节点详情"} onClose={() => setOpenNodeDrawer(false)}>
        {selectedNode ? (
          <Space direction="vertical" size={16} style={{ width: "100%" }}>
            <Card size="small" title="基础信息">
              <Space direction="vertical" size={6}>
                <Text>主机地址：{selectedNode.host}</Text>
                <Text>CPU核心：{selectedNode.cpu_cores}</Text>
                <Text>GPU数量：{selectedNode.gpu_count}</Text>
                <Text>内存容量：{selectedNode.memory_gb} GB</Text>
              </Space>
            </Card>
            <Card size="small" title="实时负载">
              <Space direction="vertical" size={12} style={{ width: "100%" }}>
                <div>
                  <Text>CPU负载</Text>
                  <Progress percent={selectedNode.current_cpu_load} />
                </div>
                <div>
                  <Text>GPU负载</Text>
                  <Progress percent={selectedNode.current_gpu_load} strokeColor="#6d5bff" />
                </div>
              </Space>
            </Card>
            <Card size="small" title="调度建议">
              <Text type="secondary">
                {selectedNode.current_cpu_load + selectedNode.current_gpu_load > 120
                  ? "该节点已接近饱和，建议优先把新任务调度到低负载节点。"
                  : "该节点负载健康，可继续接收新任务。"}
              </Text>
            </Card>
          </Space>
        ) : null}
      </Drawer>
    </Layout>
  );
}

export default App;
