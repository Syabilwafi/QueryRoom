import { Pool } from "postgres";

import bank from "./data/bank.json" with { type: "json" };
import expected from "./data/expected.json" with { type: "json" };
import schema from "./data/schema.json" with { type: "json" };
import topics from "./data/topics.json" with { type: "json" };

type TableName = "track" | "venue" | "student" | "event" | "registration" | "attendance";

const TABLE_ORDER_BY: Record<TableName, string> = {
  track: "track_id",
  venue: "venue_id",
  student: "student_id",
  event: "event_id",
  registration: "registration_id",
  attendance: "registration_id",
};

const TABLE_NAMES = Object.keys(TABLE_ORDER_BY) as TableName[];

const LIST_TABLES_SQL =
  "SELECT schemaname AS schema, tablename AS table_name FROM pg_catalog.pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema') AND schemaname NOT LIKE 'pg_toast%' ORDER BY 1,2;";

const dbUrl = Deno.env.get("SUPABASE_DB_URL") || Deno.env.get("DATABASE_URL") || "";
const pool = dbUrl ? new Pool(dbUrl, 5, true) : null;

function getCorsHeaders(req: Request): Record<string, string> {
  const configured = Deno.env.get("CORS_ORIGIN") || "*";
  const allowed = configured
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const origin = req.headers.get("origin") || "";
  const allowOrigin =
    allowed.includes("*") || !origin
      ? "*"
      : allowed.includes(origin)
        ? origin
        : allowed[0] || "*";

  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
  };
}

function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...getCorsHeaders(req),
    },
  });
}

function commandToSQL(line: string): string {
  const trimmed = line.trim();
  if (!trimmed.startsWith("\\")) return trimmed;
  if (/^\\(?:dt|d)\s*$/i.test(trimmed)) return LIST_TABLES_SQL;
  const match = /^\\d\s+(.+)$/i.exec(trimmed);
  if (match && match[1]) {
    const relation = match[1].trim().replaceAll("'", "''");
    return (
      "SELECT a.attname AS column_name, pg_catalog.format_type(a.atttypid,a.atttypmod) AS data_type, " +
      "CASE WHEN a.attnotnull THEN 'NO' ELSE 'YES' END AS nullable, " +
      "coalesce((SELECT string_agg(pg_get_constraintdef(c.oid), ', ' ORDER BY c.conname) " +
      "FROM pg_constraint c WHERE c.conrelid=a.attrelid AND a.attnum=ANY(c.conkey)),'') AS constraints " +
      "FROM pg_attribute a WHERE a.attrelid='" +
      relation +
      "'::regclass AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum;"
    );
  }
  throw new Error("Unknown terminal command. Enter \\? to see the supported commands.");
}

function displayValue(value: unknown): string {
  if (value === null || value === undefined) return "NULL";
  if (value instanceof Date) return value.toISOString().replace("T", " ").replace(/\.\d{3}Z$/, "").replace(/ 00:00:00$/, "");
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function containsDisallowedTransactionControl(sqlText: string): boolean {
  const stripped = sqlText
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/'(?:''|[^'])*'/g, "''");
  return /\b(commit|end\s+transaction|prepare\s+transaction)\b/i.test(stripped);
}

function compareExpected(
  cols: string[],
  rows: string[][],
  exp: { columns: string[]; rows: string[][] },
): string {
  if (JSON.stringify(cols) !== JSON.stringify(exp.columns)) {
    return `Check the output column names and their order. Expected ${exp.columns.join(", ")}.`;
  }
  if (rows.length !== exp.rows.length) {
    return `Expected ${exp.rows.length} rows. Your query returned ${rows.length}.`;
  }
  const wrong = rows.findIndex((row, i) => {
    const expRow = exp.rows[i];
    if (!expRow) return true;
    return row.some((val, j) => {
      const expVal = expRow[j];
      if (val === expVal) return false;
      if (
        val !== "" &&
        expVal !== undefined &&
        /^[-+]?\d+(\.\d+)?$/.test(val) &&
        /^[-+]?\d+(\.\d+)?$/.test(expVal) &&
        Number(val) === Number(expVal)
      ) {
        return false;
      }
      return true;
    });
  });
  return wrong === -1 ? "match" : `First difference at row ${wrong + 1}. Check values and sort order.`;
}

async function runSandboxedSql(
  rawQuery: string,
  expectedOutput?: { columns: string[]; rows: string[][] },
) {
  if (!pool) {
    return { ok: false, message: "SUPABASE_DB_URL is not configured." };
  }
  let query: string;
  try {
    query = commandToSQL(rawQuery);
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
  if (!query) return { ok: false, message: "Enter a query first." };
  if (containsDisallowedTransactionControl(query)) {
    return { ok: false, message: "Transaction commit statements are disabled in the shared sandbox." };
  }

  const client = await pool.connect();
  let rolledBack = false;
  try {
    await client.queryArray("BEGIN");
    await client.queryArray("SET LOCAL search_path = public");
    await client.queryArray("SET LOCAL TIME ZONE 'UTC'");
    await client.queryArray("SET LOCAL statement_timeout = '5000ms'");

    const res = await client.queryArray(query);
    const cols = (res.rowDescription?.columns ?? []).map((c) => c.name);
    const allRows = res.rows.map((r) => r.map(displayValue));
    let check = "";
    if (expectedOutput && cols.length > 0) {
      check = compareExpected(cols, allRows, expectedOutput);
    }

    await client.queryArray("ROLLBACK");
    rolledBack = true;

    return {
      ok: true,
      check,
      count: 1,
      sets:
        cols.length > 0
          ? [{ cols, total: allRows.length, rows: allRows.slice(0, 60) }]
          : [],
    };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  } finally {
    if (!rolledBack) {
      await client.queryArray("ROLLBACK").catch(() => undefined);
    }
    client.release();
  }
}

function normalizePath(url: URL): string {
  return url.pathname
    .replace(/^\/functions\/v1\/api/, "")
    .replace(/^\/api(?=\/|$)/, "") || "/";
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: getCorsHeaders(req) });
  }

  const url = new URL(req.url);
  const path = normalizePath(url);

  try {
    if (req.method === "GET" && (path === "/" || path === "/health")) {
      if (!pool) {
        return json(req, { ok: false, database: "disconnected", error: "Missing DB URL" }, 503);
      }
      const client = await pool.connect();
      try {
        await client.queryArray("SELECT 1");
      } finally {
        client.release();
      }
      return json(req, {
        ok: true,
        database: "connected",
        runtime: "supabase-edge",
        timestamp: new Date().toISOString(),
      });
    }

    if (req.method === "GET" && path === "/database/tables") {
      if (!pool) return json(req, { error: "Database unavailable" }, 503);
      const client = await pool.connect();
      try {
        const res = await client.queryObject<{ table_name: string; row_count: string }>(
          `
            SELECT 'track' AS table_name, count(*)::text AS row_count FROM public.track
            UNION ALL SELECT 'venue', count(*)::text FROM public.venue
            UNION ALL SELECT 'student', count(*)::text FROM public.student
            UNION ALL SELECT 'event', count(*)::text FROM public.event
            UNION ALL SELECT 'registration', count(*)::text FROM public.registration
            UNION ALL SELECT 'attendance', count(*)::text FROM public.attendance
          `,
        );
        const counts = new Map(res.rows.map((r) => [r.table_name, Number(r.row_count)]));
        const tables = TABLE_NAMES.map((name) => {
          const [description, columns] = schema[name];
          return { name, description, columns, rowCount: counts.get(name) ?? 0 };
        });
        return json(req, { tables });
      } finally {
        client.release();
      }
    }

    const tableMatch = /^\/database\/tables\/([a-z_]+)$/.exec(path);
    if (req.method === "GET" && tableMatch) {
      const tableName = tableMatch[1] as TableName;
      if (!TABLE_NAMES.includes(tableName)) {
        return json(req, { error: `Unknown table: ${tableName}` }, 400);
      }
      if (!pool) return json(req, { error: "Database unavailable" }, 503);
      const page = Math.max(1, Number(url.searchParams.get("page") || 1) || 1);
      const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get("pageSize") || 12) || 12));
      const offset = (page - 1) * pageSize;
      const orderBy = TABLE_ORDER_BY[tableName];
      const [description, columns] = schema[tableName];

      const client = await pool.connect();
      try {
        const countRes = await client.queryObject<{ total: string }>(
          `SELECT count(*)::text AS total FROM public.${tableName}`,
        );
        const rowsRes = await client.queryArray(
          `SELECT * FROM public.${tableName} ORDER BY ${orderBy} LIMIT $1 OFFSET $2`,
          [pageSize, offset],
        );
        return json(req, {
          table: tableName,
          description,
          columns,
          total: Number(countRes.rows[0]?.total ?? 0),
          page,
          pageSize,
          rows: rowsRes.rows.map((r) => r.map(displayValue)),
        });
      } finally {
        client.release();
      }
    }

    if (req.method === "GET" && path === "/problems") {
      const topic = url.searchParams.has("topic") ? Number(url.searchParams.get("topic")) : -1;
      const level = url.searchParams.has("level") ? Number(url.searchParams.get("level")) : 0;
      const search = (url.searchParams.get("search") || "").trim().toLowerCase();
      const pageSize = Math.min(36, Math.max(1, Number(url.searchParams.get("pageSize") || 8) || 8));
      const filtered = bank.filter((q) => {
        if (topic !== -1 && q.t !== topic) return false;
        if (level !== 0 && q.level !== level) return false;
        if (!search) return true;
        return [q.title, q.prompt, topics[q.t] ?? "", `Q${String(q.id).padStart(2, "0")}`]
          .join(" ")
          .toLowerCase()
          .includes(search);
      });
      const total = filtered.length;
      const totalPages = Math.max(1, Math.ceil(total / pageSize));
      const page = Math.min(Math.max(1, Number(url.searchParams.get("page") || 1) || 1), totalPages);
      return json(req, {
        topics,
        total,
        page,
        pageSize,
        totalPages,
        items: filtered.slice((page - 1) * pageSize, page * pageSize),
      });
    }

    const problemMatch = /^\/problems\/(\d+)$/.exec(path);
    if (req.method === "GET" && problemMatch) {
      const id = Number(problemMatch[1]);
      const problem = bank.find((q) => q.id === id);
      if (!problem) return json(req, { error: "Problem not found" }, 404);
      return json(req, { problem });
    }

    const checkMatch = /^\/problems\/(\d+)\/check$/.exec(path);
    if (req.method === "POST" && checkMatch) {
      const id = Number(checkMatch[1]);
      const problem = bank.find((q) => q.id === id);
      if (!problem) return json(req, { error: "Problem not found" }, 404);
      const body = (await req.json()) as { query?: string };
      if (!body.query?.trim()) return json(req, { ok: false, message: "Query is required" }, 400);
      const exp = (expected as Record<string, { columns: string[]; rows: string[][] }>)[String(id)];
      const result = await runSandboxedSql(body.query, exp);
      return json(req, result);
    }

    if (req.method === "POST" && path === "/sql/execute") {
      const body = (await req.json()) as { query?: string };
      if (!body.query?.trim()) {
        return json(req, { ok: false, message: "Enter a query first." }, 400);
      }
      const result = await runSandboxedSql(body.query);
      return json(req, result);
    }

    const progressMatch = /^\/progress\/([^/]+)$/.exec(path);
    if (progressMatch) {
      if (!pool) return json(req, { error: "Database unavailable" }, 503);
      const workspaceId = decodeURIComponent(progressMatch[1]!);
      const client = await pool.connect();
      try {
        if (req.method === "GET") {
          const res = await client.queryObject<{
            problem_id: number;
            completed: boolean;
            draft_sql: string;
            notes: string;
          }>(
            "SELECT problem_id, completed, draft_sql, notes FROM public.lab_progress WHERE workspace_id = $1",
            [workspaceId],
          );
          const done: Record<number, boolean> = {};
          const draft: Record<number, string> = {};
          const notes: Record<number, string> = {};
          for (const row of res.rows) {
            if (row.completed) done[row.problem_id] = true;
            if (row.draft_sql) draft[row.problem_id] = row.draft_sql;
            if (row.notes) notes[row.problem_id] = row.notes;
          }
          return json(req, { workspaceId, done, draft, notes });
        }

        if (req.method === "PUT") {
          const body = (await req.json()) as {
            entries?: Array<{
              problemId: number;
              completed: boolean;
              draftSql: string;
              notes: string;
            }>;
          };
          const entries = body.entries ?? [];
          for (const entry of entries) {
            await client.queryArray(
              `INSERT INTO public.lab_progress (workspace_id, problem_id, completed, draft_sql, notes, updated_at)
               VALUES ($1, $2, $3, $4, $5, now())
               ON CONFLICT (workspace_id, problem_id) DO UPDATE SET
                 completed = EXCLUDED.completed,
                 draft_sql = EXCLUDED.draft_sql,
                 notes = EXCLUDED.notes,
                 updated_at = now()`,
              [workspaceId, entry.problemId, entry.completed, entry.draftSql, entry.notes],
            );
          }
          return json(req, { saved: entries.length });
        }
      } finally {
        client.release();
      }
    }

    return json(req, { error: "Not found" }, 404);
  } catch (err) {
    return json(
      req,
      { ok: false, error: err instanceof Error ? err.message : "Internal server error" },
      500,
    );
  }
});
