import axios from "axios";

const AUTH_TOKEN_KEY = "scheduler_access_token";

export const client = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || "http://localhost:8207/api",
  timeout: 10000
});

export const getStoredToken = (): string => {
  return localStorage.getItem(AUTH_TOKEN_KEY) || "";
};

export const setAuthToken = (token: string): void => {
  localStorage.setItem(AUTH_TOKEN_KEY, token);
};

export const clearAuthToken = (): void => {
  localStorage.removeItem(AUTH_TOKEN_KEY);
};

client.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export type TaskType = "CPU" | "GPU";
export type TaskStatus = "QUEUED" | "RUNNING" | "SUCCESS" | "FAILED";

export interface NodeItem {
  id: number;
  name: string;
  host: string;
  cpu_cores: number;
  gpu_count: number;
  memory_gb: number;
  current_cpu_load: number;
  current_gpu_load: number;
  status: "ACTIVE" | "INACTIVE";
}

export interface TaskItem {
  id: number;
  name: string;
  task_type: TaskType;
  parameters: Record<string, unknown>;
  priority: number;
  timeout_seconds: number;
  status: TaskStatus;
  assigned_node_id: number | null;
  assigned_node_name: string | null;
  started_at: string | null;
  ended_at: string | null;
  error_message: string | null;
  created_at: string;
}

export interface TaskLogItem {
  id: number;
  level: string;
  message: string;
  created_at: string;
}

export interface NotificationItem {
  id: number;
  task_id: number;
  channel: string;
  message: string;
  created_at: string;
}

export interface Overview {
  queued_tasks: number;
  running_tasks: number;
  success_tasks: number;
  failed_tasks: number;
  active_nodes: number;
  notifications: NotificationItem[];
}

export interface LoginResponse {
  token: string;
  username: string;
  role: string;
  expires_at: string;
}

export interface InsightEvent {
  task_name: string;
  level: "INFO" | "ERROR" | "WARN" | "DEBUG" | string;
  message: string;
  created_at: string;
}

export interface InsightData {
  total_tasks: number;
  success_rate: number;
  avg_duration_seconds: number;
  busy_nodes: number;
  queue_pressure: number;
  gpu_node_count: number;
  recent_events: InsightEvent[];
}
