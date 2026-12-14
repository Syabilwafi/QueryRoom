import { eq } from "drizzle-orm";
import { types as pgTypes, type QueryArrayResult } from "pg";

import type { Database } from "./index";
import { labProgress } from "./schema";

export type TableName = "track" | "venue" | "student" | "event" | "registration" | "attendance";

export interface ExpectedOutput {
  columns: string[];
  rows: string[][];
}

export interface QueryResultSet {
  cols: string[];
  total: number;
  rows: string[][];
}

export interface SqlExecutionResult {
  ok: boolean;
  check?: string;
  count?: number;
  sets?: QueryResultSet[];
  message?: string;
}

export interface ProgressEntryInput {
  problemId: number;
  completed: boolean;
  draftSql: string;
  notes: string;
}

export const TABLE_ORDER_BY: Record<TableName, string> = {
  track: "track_id",
  venue: "venue_id",
  student: "student_id",
  event: "event_id",
  registration: "registration_id",
  attendance: "registration_id",
};

export const TABLE_NAMES = Object.keys(TABLE_ORDER_BY) as TableName[];

export const LIST_TABLES_SQL =
  "SELECT schemaname AS schema, tablename AS table_name FROM pg_catalog.pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema') AND schemaname NOT LIKE 'pg_toast%' ORDER BY 1,2;";

export function isTableName(value: string): value is TableName {
  return Object.prototype.hasOwnProperty.call(TABLE_ORDER_BY, value);
}

export function commandToSQL(line: string): string {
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
  if (value instanceof Date) return value.toISOString().replace(/T00:00:00\.000Z$/, "");
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

// Keep DATE (1082), TIMESTAMP (1114), and TIMESTAMPTZ (1184) as raw PostgreSQL strings
const RAW_DATE_OIDS = new Set([1082, 1114, 1184]);
const rawTextParser = (val: string) => val;

const sandboxTypeParsers = {
  getTypeParser(oid: number, format?: "text" | "binary") {
    if (format !== "binary" && RAW_DATE_OIDS.has(oid)) {
      return rawTextParser as ReturnType<typeof pgTypes.getTypeParser>;
    }
    return pgTypes.getTypeParser(oid, format);
  },
};

function containsDisallowedTransactionControl(sqlText: string): boolean {
  const stripped = sqlText
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/'(?:''|[^'])*'/g, "''");
  return /\b(commit|end\s+transaction|prepare\s+transaction)\b/i.test(stripped);
}

function compareExpected(cols: string[], rows: string[][], exp: ExpectedOutput): string {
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
  return wrong === -1
    ? "match"
    : `First difference at row ${wrong + 1}. Check values and sort order.`;
}

export async function getTableCounts(db: Database): Promise<Map<string, number>> {
  const countsResult = await db.$pool.query<{ table_name: string; row_count: string }>(
    `
      SELECT 'track' AS table_name, count(*)::text AS row_count FROM public.track
      UNION ALL SELECT 'venue', count(*)::text FROM public.venue
      UNION ALL SELECT 'student', count(*)::text FROM public.student
      UNION ALL SELECT 'event', count(*)::text FROM public.event
      UNION ALL SELECT 'registration', count(*)::text FROM public.registration
      UNION ALL SELECT 'attendance', count(*)::text FROM public.attendance
    `,
  );

  const countMap = new Map<string, number>();
  for (const row of countsResult.rows) {
    countMap.set(row.table_name, Number(row.row_count));
  }
  return countMap;
}

export async function queryTablePage(
  db: Database,
  tableName: TableName,
  page = 1,
  pageSize = 12,
) {
  const safePageSize = Math.min(Math.max(pageSize, 1), 100);
  const safePage = Math.max(page, 1);
  const offset = (safePage - 1) * safePageSize;
  const orderBy = TABLE_ORDER_BY[tableName];

  const [countRes, rowsRes] = await Promise.all([
    db.$pool.query<{ total: string }>(`SELECT count(*)::text AS total FROM public.${tableName}`),
    db.$pool.query({
      text: `SELECT * FROM public.${tableName} ORDER BY ${orderBy} LIMIT $1 OFFSET $2`,
      values: [safePageSize, offset],
      rowMode: "array",
      types: sandboxTypeParsers,
    }),
  ]);

  return {
    total: Number(countRes.rows[0]?.total ?? 0),
    page: safePage,
    pageSize: safePageSize,
    rows: rowsRes.rows.map((r: unknown[]) => r.map(displayValue)),
  };
}

export async function executeSandboxedSql(
  db: Database,
  rawQuery: string,
  expectedOutput?: ExpectedOutput,
): Promise<SqlExecutionResult> {
  const trimmed = rawQuery.trim();
  if (!trimmed) {
    return { ok: false, message: "Enter a query first." };
  }

  let query: string;
  try {
    query = commandToSQL(trimmed);
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }

  if (containsDisallowedTransactionControl(query)) {
    return {
      ok: false,
      message: "Transaction commit statements are disabled in the shared sandbox.",
    };
  }

  if (!db.$sandboxPool) return { ok: false, message: "Server SQL needs a separate practice database. Use Browser PGlite or configure SANDBOX_DATABASE_URL." };
  const client = await db.$sandboxPool.connect();
  let rolledBack = false;
  try {
    const isolation = await client.query("SELECT to_regclass('public.app_users') IS NULL AND to_regclass('public.lab_progress') IS NULL AS isolated");
    if (!isolation.rows[0]?.isolated) return { ok: false, message: "Select a practice database without account or progress tables." };
    await client.query("BEGIN");
    await client.query("SET LOCAL search_path = public");
    await client.query("SET LOCAL TIME ZONE 'UTC'");
    await client.query("SET LOCAL statement_timeout = '5000ms'");

    const rawResult = await client.query({
      text: query,
      rowMode: "array",
      types: sandboxTypeParsers,
    } as unknown as Parameters<typeof client.query>[0]);

    const results: QueryArrayResult[] = Array.isArray(rawResult)
      ? (rawResult as QueryArrayResult[])
      : [rawResult as unknown as QueryArrayResult];

    const visible = results.filter((r) => r.fields && r.fields.length > 0);
    const last = visible.at(-1);
    const allRows = last ? last.rows.map((r) => r.map(displayValue)) : [];

    let check = "";
    if (expectedOutput && last) {
      const cols = last.fields.map((f) => f.name);
      check = compareExpected(cols, allRows, expectedOutput);
    }

    await client.query("ROLLBACK");
    rolledBack = true;

    return {
      ok: true,
      check,
      count: results.length,
      sets: visible.map((r) => ({
        cols: r.fields.map((f) => f.name),
        total: r.rows.length,
        rows: r.rows.slice(0, 60).map((row) => row.map(displayValue)),
      })),
    };
  } catch (err) {
    const pgErr = err as { message?: string; detail?: string };
    const msg = pgErr.message ?? "PostgreSQL query error.";
    return {
      ok: false,
      message: pgErr.detail ? `${msg} · ${pgErr.detail}` : msg,
    };
  } finally {
    if (!rolledBack) {
      await client.query("ROLLBACK").catch(() => undefined);
    }
    client.release(true);
  }
}

export async function getWorkspaceProgress(db: Database, workspaceId: string) {
  const rows = await db
    .select()
    .from(labProgress)
    .where(eq(labProgress.workspaceId, workspaceId));

  const done: Record<number, boolean> = {};
  const draft: Record<number, string> = {};
  const notes: Record<number, string> = {};

  for (const row of rows) {
    if (row.completed) done[row.problemId] = true;
    if (row.draftSql) draft[row.problemId] = row.draftSql;
    if (row.notes) notes[row.problemId] = row.notes;
  }

  return { workspaceId, done, draft, notes };
}

export async function upsertWorkspaceProgress(
  db: Database,
  workspaceId: string,
  entries: ProgressEntryInput[],
) {
  if (entries.length === 0) return { saved: 0 };

  const now = new Date().toISOString();
  for (const entry of entries) {
    await db
      .insert(labProgress)
      .values({
        workspaceId,
        problemId: entry.problemId,
        completed: entry.completed,
        draftSql: entry.draftSql,
        notes: entry.notes,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [labProgress.workspaceId, labProgress.problemId],
        set: {
          completed: entry.completed,
          draftSql: entry.draftSql,
          notes: entry.notes,
          updatedAt: now,
        },
      });
  }

  return { saved: entries.length };
}
