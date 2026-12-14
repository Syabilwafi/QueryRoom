import type { QueryResultSet } from "@/lib/pglite-engine";
import type { TableName } from "@/lib/lab-data";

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

export function getApiBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_SERVER_URL || "http://localhost:3000";
  return raw.replace(/\/$/, "");
}

function buildHeaders(extra?: Record<string, string>): HeadersInit {
  const headers: Record<string, string> = { ...extra };
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (anonKey) {
    headers.apikey = anonKey;
    headers.Authorization = `Bearer ${anonKey}`;
  }
  return headers;
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const url = `${getApiBaseUrl()}${path}`;
  const res = await fetch(url, {
    ...init,
    headers: buildHeaders(init?.headers as Record<string, string> | undefined),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(body || `API error ${res.status}`);
  }
  return (await res.json()) as T;
}

export async function checkApiHealth(): Promise<{ ok: boolean; database: string }> {
  return apiFetch("/health");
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
