import { Pool } from "postgres";

import bank from "./data/bank.json" with { type: "json" };
import expected from "./data/expected.json" with { type: "json" };
import schema from "./data/schema.json" with { type: "json" };
import topics from "./data/topics.json" with { type: "json" };

type TableName = "track" | "venue" | "student" | "event" | "registration" | "attendance";
type UserRole = "student" | "instructor";

interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
}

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
const sandboxUrl = Deno.env.get("SANDBOX_DATABASE_URL");
const sandboxPool = sandboxUrl && sandboxUrl !== dbUrl ? new Pool(sandboxUrl, 5, true) : null;
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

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

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i]! ^ b[i]!;
  }
  return diff === 0;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function base64UrlDecode(str: string): Uint8Array {
  const pad = str.length % 4 === 0 ? "" : "=".repeat(4 - (str.length % 4));
  const binary = atob(str.replaceAll("-", "+").replaceAll("_", "/") + pad);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

async function hmacSha256(keyBytes: Uint8Array, message: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, textEncoder.encode(message));
  return new Uint8Array(sig);
}

async function getAuthSecret(): Promise<string> {
  const configured = Deno.env.get("AUTH_SECRET");
  if (!configured || configured.length < 32) throw new Error("Configure AUTH_SECRET with at least 32 characters.");
  return configured;
}

async function hashPassword(password: string): Promise<string> {
  const saltBytes = crypto.getRandomValues(new Uint8Array(16));
  const saltHex = toHex(saltBytes);
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const derivedBits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: textEncoder.encode(saltHex), iterations: 100_000, hash: "SHA-256" },
    keyMaterial,
    256,
  );
  return `pbkdf2:100000:${saltHex}:${toHex(new Uint8Array(derivedBits))}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split(":");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const iterations = Number(parts[1]);
  const saltHex = parts[2];
  const expectedHex = parts[3];
  if (!Number.isFinite(iterations) || !saltHex || !expectedHex) return false;
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const derivedBits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: textEncoder.encode(saltHex), iterations, hash: "SHA-256" },
    keyMaterial,
    256,
  );
  return timingSafeEqualBytes(new Uint8Array(derivedBits), fromHex(expectedHex));
}

async function signAuthToken(user: AuthUser): Promise<string> {
  const secret = await getAuthSecret();
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(textEncoder.encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const payload = base64UrlEncode(
    textEncoder.encode(
      JSON.stringify({
        sub: user.id,
        email: user.email,
        name: user.fullName,
        role: user.role,
        iat: now,
        exp: now + 60 * 60 * 24 * 7,
      }),
    ),
  );
  const sig = await hmacSha256(textEncoder.encode(secret), `${header}.${payload}`);
  return `${header}.${payload}.${base64UrlEncode(sig)}`;
}

async function verifyAuthToken(token: string): Promise<AuthUser | null> {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts;
  if (!header || !payload || !signature) return null;

  const secret = await getAuthSecret();
  const expectedSig = base64UrlEncode(
    await hmacSha256(textEncoder.encode(secret), `${header}.${payload}`),
  );
  if (!timingSafeEqualBytes(textEncoder.encode(signature), textEncoder.encode(expectedSig))) {
    return null;
  }

  try {
    const parsed = JSON.parse(textDecoder.decode(base64UrlDecode(payload))) as {
      sub?: string;
      email?: string;
      name?: string;
      role?: string;
      exp?: number;
    };
    if (!parsed.sub || !parsed.email || !parsed.exp || parsed.exp <= Math.floor(Date.now() / 1000)) {
      return null;
    }
    return {
      id: parsed.sub,
      email: parsed.email,
      fullName: parsed.name || parsed.email,
      role: parsed.role === "instructor" ? "instructor" : "student",
    };
  } catch {
    return null;
  }
}

async function resolveAuthUser(req: Request): Promise<AuthUser | null> {
  const authHeader = req.headers.get("authorization") || "";
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  const token = match?.[1]?.trim();
  if (!token) return null;

  const localUser = await verifyAuthToken(token);
  if (localUser && pool) {
    const client = await pool.connect();
    try {
      const res = await client.queryObject<{
        user_id: string;
        email: string;
        full_name: string;
        role: string;
      }>("SELECT user_id, email, full_name, role FROM public.app_users WHERE user_id = $1 LIMIT 1", [
        localUser.id,
      ]);
      const row = res.rows[0];
      if (!row) return null;
      return {
        id: row.user_id,
        email: row.email,
        fullName: row.full_name,
        role: row.role === "instructor" ? "instructor" : "student",
      };
    } finally {
      client.release();
    }
  }
  return null;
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
  if (value instanceof Date) {
    return value
      .toISOString()
      .replace("T", " ")
      .replace(/\.\d{3}Z$/, "")
      .replace(/ 00:00:00$/, "");
  }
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
  if (!sandboxPool) {
    return { ok: false, message: "Server SQL needs a separate practice database. Use Browser PGlite or configure SANDBOX_DATABASE_URL." };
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

  const client = await sandboxPool.connect();
  let rolledBack = false;
  try {
    const isolation = await client.queryObject<{ isolated: boolean }>("SELECT to_regclass('public.app_users') IS NULL AND to_regclass('public.lab_progress') IS NULL AS isolated");
    if (!isolation.rows[0]?.isolated) return { ok: false, message: "Select a practice database without account or progress tables." };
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
  return (
    url.pathname
      .replace(/^\/functions\/v1\/api/, "")
      .replace(/^(?:\/api(?=\/|$))+/, "") || "/"
  );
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

    // Auth routes
    if (req.method === "POST" && path === "/auth/register") {
      if (!pool) return json(req, { ok: false, error: "Database unavailable" }, 503);
      const body = (await req.json()) as { email?: string; fullName?: string; password?: string };
      const email = (body.email || "").trim().toLowerCase();
      const fullName = (body.fullName || "").trim();
      const password = body.password || "";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || fullName.length < 2 || fullName.length > 100 || password.length < 8 || password.length > 128) {
        return json(
          req,
          { ok: false, error: "Valid email, full name (2+ chars), and password (8+ chars) required." },
          400,
        );
      }

      const client = await pool.connect();
      try {
        const user: AuthUser = { id: crypto.randomUUID(), email, fullName, role: "student" };
        const token = await signAuthToken(user);
        const passwordHash = await hashPassword(password);
        const inserted = await client.queryArray(
          "INSERT INTO public.app_users (user_id, email, full_name, password_hash, role) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (email) DO NOTHING RETURNING user_id",
          [user.id, email, fullName, passwordHash, user.role],
        );
        if (!inserted.rows.length) return json(req, { ok: false, error: "An account with this email already exists." }, 409);
        return json(req, { ok: true, token, user }, 201);
      } finally {
        client.release();
      }
    }

    if (req.method === "POST" && path === "/auth/login") {
      if (!pool) return json(req, { ok: false, error: "Database unavailable" }, 503);
      const body = (await req.json()) as { email?: string; password?: string };
      const email = (body.email || "").trim().toLowerCase();
      const password = body.password || "";
      const client = await pool.connect();
      try {
        const res = await client.queryObject<{
          user_id: string;
          email: string;
          full_name: string;
          password_hash: string;
          role: string;
        }>(
          "SELECT user_id, email, full_name, password_hash, role FROM public.app_users WHERE email = $1 LIMIT 1",
          [email],
        );
        const row = res.rows[0];
        if (!row || !(await verifyPassword(password, row.password_hash))) {
          return json(req, { ok: false, error: "Invalid email or password." }, 401);
        }
        const user: AuthUser = {
          id: row.user_id,
          email: row.email,
          fullName: row.full_name,
          role: row.role === "instructor" ? "instructor" : "student",
        };
        const token = await signAuthToken(user);
        return json(req, { ok: true, token, user });
      } finally {
        client.release();
      }
    }

    if (req.method === "GET" && path === "/auth/me") {
      const authUser = await resolveAuthUser(req);
      if (!authUser) {
        return json(req, { ok: false, error: "Authentication required." }, 401);
      }
      return json(req, { ok: true, user: authUser });
    }

    // Instructor RBAC routes
    if (req.method === "GET" && path === "/admin/overview") {
      const authUser = await resolveAuthUser(req);
      if (!authUser) return json(req, { ok: false, error: "Authentication required." }, 401);
      if (authUser.role !== "instructor") {
        return json(req, { ok: false, error: "Forbidden. Requires instructor role." }, 403);
      }
      if (!pool) return json(req, { ok: false, error: "Database unavailable" }, 503);
      const client = await pool.connect();
      try {
        const res = await client.queryObject<{
          user_id: string;
          email: string;
          full_name: string;
          role: string;
          created_at: string;
          completed_count: number;
          draft_count: number;
        }>(`
          SELECT
            u.user_id,
            u.email,
            u.full_name,
            u.role,
            u.created_at::text,
            coalesce(count(p.problem_id) filter (where p.completed = true), 0)::int AS completed_count,
            coalesce(count(p.problem_id) filter (where p.draft_sql <> '' or p.notes <> ''), 0)::int AS draft_count
          FROM public.app_users u
          LEFT JOIN public.lab_progress p ON p.workspace_id = u.user_id
          GROUP BY u.user_id, u.email, u.full_name, u.role, u.created_at
          ORDER BY u.created_at DESC
        `);
        return json(req, {
          ok: true,
          users: res.rows.map((r) => ({
            userId: r.user_id,
            email: r.email,
            fullName: r.full_name,
            role: r.role === "instructor" ? "instructor" : "student",
            createdAt: r.created_at,
            completedCount: r.completed_count,
            draftCount: r.draft_count,
          })),
        });
      } finally {
        client.release();
      }
    }

    const adminRoleMatch = /^\/admin\/users\/([^/]+)\/role$/.exec(path);
    if (req.method === "PUT" && adminRoleMatch) {
      const authUser = await resolveAuthUser(req);
      if (!authUser) return json(req, { ok: false, error: "Authentication required." }, 401);
      if (authUser.role !== "instructor") {
        return json(req, { ok: false, error: "Forbidden. Requires instructor role." }, 403);
      }
      if (!pool) return json(req, { ok: false, error: "Database unavailable" }, 503);
      const userId = decodeURIComponent(adminRoleMatch[1]!);
      if (authUser.id === userId) return json(req, { ok: false, error: "You cannot change your own role." }, 400);
      const body = (await req.json()) as { role?: string };
      if (body.role !== "student" && body.role !== "instructor") {
        return json(req, { ok: false, error: "Invalid role." }, 400);
      }
      const client = await pool.connect();
      try {
        const res = await client.queryObject<{
          user_id: string;
          email: string;
          full_name: string;
          role: string;
        }>(
          "UPDATE public.app_users SET role = $1 WHERE user_id = $2 RETURNING user_id, email, full_name, role",
          [body.role, userId],
        );
        const row = res.rows[0];
        if (!row) return json(req, { ok: false, error: "User not found." }, 404);
        return json(req, {
          ok: true,
          user: {
            userId: row.user_id,
            email: row.email,
            fullName: row.full_name,
            role: row.role,
          },
        });
      } finally {
        client.release();
      }
    }

    // Public database & problem bank routes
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

    // Protected execution & workspace progress routes
    const checkMatch = /^\/problems\/(\d+)\/check$/.exec(path);
    if (req.method === "POST" && checkMatch) {
      const authUser = await resolveAuthUser(req);
      if (!authUser) {
        return json(req, { ok: false, error: "Authentication required." }, 401);
      }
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
      const authUser = await resolveAuthUser(req);
      if (!authUser) {
        return json(req, { ok: false, error: "Authentication required." }, 401);
      }
      const body = (await req.json()) as { query?: string };
      if (!body.query?.trim()) {
        return json(req, { ok: false, message: "Enter a query first." }, 400);
      }
      const result = await runSandboxedSql(body.query);
      return json(req, result);
    }

    const progressMatch = /^\/progress\/([^/]+)$/.exec(path);
    if (progressMatch) {
      const authUser = await resolveAuthUser(req);
      if (!authUser) {
        return json(req, { ok: false, error: "Authentication required." }, 401);
      }
      const workspaceId = decodeURIComponent(progressMatch[1]!);
      if (authUser.role !== "instructor" && workspaceId !== authUser.id) {
        return json(
          req,
          { ok: false, error: "Forbidden. You can only access your own workspace progress." },
          403,
        );
      }
      if (!pool) return json(req, { error: "Database unavailable" }, 503);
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
      { ok: false, error: "Internal server error" },
      500,
    );
  }
});
