export interface QueryResultSet {
  cols: string[];
  total: number;
  rows: string[][];
}

export interface WorkerResponse {
  ok: boolean;
  check?: string;
  count?: number;
  sets?: QueryResultSet[];
  message?: string;
}

export interface EngineAssets {
  "pglite.wasm": string;
  "pglite.data": string;
  "initdb.wasm": string;
}

export const LIST_TABLES_SQL =
  "SELECT schemaname AS schema, tablename AS table_name FROM pg_catalog.pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema') AND schemaname NOT LIKE 'pg_toast%' ORDER BY 1,2;";

export const TERMINAL_EXAMPLES: Array<[label: string, sql: string]> = [
  ["List tables", "\\dt"],
  ["Describe registration", "\\d public.registration"],
  [
    "Count bookings",
    "SELECT status, count(*) AS bookings\nFROM registration\nGROUP BY status\nORDER BY bookings DESC;",
  ],
  [
    "Preview sessions",
    "SELECT event_id, title, starts_at\nFROM event\nORDER BY starts_at, event_id\nLIMIT 8;",
  ],
];

export function commandToSQL(line: string): string {
  if (!line.startsWith("\\")) return line;
  if (/^\\(?:dt|d)\s*$/i.test(line)) return LIST_TABLES_SQL;
  const match = /^\\d\s+(.+)$/i.exec(line);
  if (match) {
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

let dumpPromise: Promise<string> | null = null;

export function loadCampusDump(): Promise<string> {
  if (!dumpPromise) {
    dumpPromise = fetch("/downloads/campus-festival.txt").then((res) => {
      if (!res.ok) {
        dumpPromise = null;
        throw new Error("Failed to load campus-festival.txt");
      }
      return res.text();
    });
  }
  return dumpPromise;
}

export function getEngineConfig(): { entry: string; assets: EngineAssets } {
  const origin = window.location.origin;
  return {
    entry: "/engine/query-worker.js",
    assets: {
      "pglite.wasm": new URL("/engine/pglite.wasm", origin).href,
      "pglite.data": new URL("/engine/pglite.data", origin).href,
      "initdb.wasm": new URL("/engine/initdb.wasm", origin).href,
    },
  };
}
