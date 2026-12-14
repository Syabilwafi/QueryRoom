import type { TableName } from "@/lib/lab-data";
import type { QueryResultSet } from "@/lib/pglite-engine";

export type UserRole = "student" | "instructor";

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
}

export interface AuthSessionResponse {
  ok: boolean;
  token: string;
  user: AuthUser;
}

export interface AdminUserSummary {
  userId: string;
  email: string;
  fullName: string;
  role: UserRole;
  createdAt: string;
  completedCount: number;
  draftCount: number;
}

export interface ApiSqlResult {
  ok: boolean;
  check?: string;
  count?: number;
  sets?: QueryResultSet[];
  message?: string;
}

export interface ApiTableRowsResponse {
  table: TableName;
  total: number;
  page: number;
  pageSize: number;
  rows: string[][];
}

export interface ApiProgressPayload {
  workspaceId: string;
  done: Record<number, boolean>;
  draft: Record<number, string>;
  notes: Record<number, string>;
}

export const SESSION_EXPIRED_EVENT = "queryroom:session-expired";
let memoryToken: string | null = null;
export const TOKEN_STORAGE_KEY = "queryroom.authToken.v1";

export function getStoredAuthToken(): string | null {
  try {
    return typeof window !== "undefined" ? localStorage.getItem(TOKEN_STORAGE_KEY) : null;
  } catch {
    return memoryToken;
  }
}

export function setStoredAuthToken(token: string | null) {
  try {
    if (typeof window === "undefined") return;
    memoryToken = token;
    if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
    else localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function getApiBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_SERVER_URL || "http://localhost:3000";
  return raw.replace(/\/$/, "");
}

function buildHeaders(token: string | null, extra?: Record<string, string>): HeadersInit {
  const headers: Record<string, string> = { ...extra };
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (anonKey) {
    headers.apikey = anonKey;
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  return headers;
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const url = `${getApiBaseUrl()}${path}`;
  const token = getStoredAuthToken();
  const res = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
    ...init,
    headers: buildHeaders(token, init?.headers as Record<string, string> | undefined),
  });
  if (!res.ok) {
    if (res.status === 401 && token && token === getStoredAuthToken() && path !== "/api/auth/login" && path !== "/api/auth/register") {
      setStoredAuthToken(null);
      window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
    }
    const payload = await res.json().catch(() => null);
    throw new Error(payload?.error || payload?.message || `API request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

export async function checkApiHealth(): Promise<{ ok: boolean; database: string }> {
  return apiFetch("/health");
}

export async function registerAccount(input: {
  email: string;
  fullName: string;
  password: string;
}): Promise<AuthSessionResponse> {
  return apiFetch("/api/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function loginAccount(input: {
  email: string;
  password: string;
}): Promise<AuthSessionResponse> {
  return apiFetch("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function fetchCurrentUser(): Promise<{ ok: boolean; user: AuthUser }> {
  return apiFetch("/api/auth/me");
}

export async function executeApiSql(query: string): Promise<ApiSqlResult> {
  return apiFetch("/api/sql/execute", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query }),
  });
}

export async function checkApiProblemSql(problemId: number, query: string): Promise<ApiSqlResult> {
  return apiFetch(`/api/problems/${problemId}/check`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query }),
  });
}

export async function fetchApiTableRows(
  table: TableName,
  page: number,
  pageSize: number,
): Promise<ApiTableRowsResponse> {
  return apiFetch(`/api/database/tables/${table}?page=${page}&pageSize=${pageSize}`);
}

export async function fetchApiProgress(workspaceId: string): Promise<ApiProgressPayload> {
  return apiFetch(`/api/progress/${encodeURIComponent(workspaceId)}`);
}

export async function saveApiProgress(
  workspaceId: string,
  entries: Array<{
    problemId: number;
    completed: boolean;
    draftSql: string;
    notes: string;
  }>,
): Promise<{ saved: number }> {
  return apiFetch(`/api/progress/${encodeURIComponent(workspaceId)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ entries }),
  });
}

export async function fetchAdminOverview(): Promise<{
  ok: boolean;
  users: AdminUserSummary[];
}> {
  return apiFetch("/api/admin/overview");
}

export async function updateAdminUserRole(
  userId: string,
  role: UserRole,
): Promise<{ ok: boolean; user: Pick<AdminUserSummary, "userId" | "email" | "fullName" | "role"> }> {
  return apiFetch(`/api/admin/users/${encodeURIComponent(userId)}/role`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role }),
  });
}
