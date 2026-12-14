import {
  type Database,
  executeSandboxedSql,
  type ExpectedOutput,
  getTableCounts,
  getWorkspaceProgress,
  isTableName,
  queryTablePage,
  TABLE_NAMES,
  type TableName,
  upsertWorkspaceProgress,
} from "@WebsiteBasdat/db";

import bankJson from "../data/bank.json";
import expectedJson from "../data/expected.json";
import schemaJson from "../data/schema.json";
import topicsJson from "../data/topics.json";

export type ProblemMode = "SQL" | "Lab" | "Written" | "Algebra";
export type DifficultyLevel = 1 | 2 | 3;

export interface Problem {
  id: number;
  t: number;
  level: DifficultyLevel;
  title: string;
  mode: ProblemMode;
  prompt: string;
  hint: string;
  answer: string;
  sql: string;
}

export type SchemaColumn = [columnName: string, typeAndConstraints: string, meaning: string];
export type TableSchema = [description: string, columns: SchemaColumn[]];
export type SchemaMap = Record<TableName, TableSchema>;

export const topics: string[] = topicsJson;
export const bank: Problem[] = bankJson as Problem[];
export const schema: SchemaMap = schemaJson as SchemaMap;
export const expected: Record<string, ExpectedOutput> = expectedJson;

export {
  executeSandboxedSql,
  getWorkspaceProgress,
  isTableName,
  TABLE_NAMES,
  upsertWorkspaceProgress,
};
export type { TableName };

export function listProblems(input: {
  topic?: number;
  level?: number;
  search?: string;
  page?: number;
  pageSize?: number;
}) {
  const topic = input.topic ?? -1;
  const level = input.level ?? 0;
  const searchTerm = (input.search ?? "").trim().toLowerCase();
  const pageSize = Math.min(Math.max(input.pageSize ?? 8, 1), 36);

  const filtered = bank.filter((q) => {
    if (topic !== -1 && q.t !== topic) return false;
    if (level !== 0 && q.level !== level) return false;
    if (!searchTerm) return true;
    const topicLabel = topics[q.t] ?? "";
    const num = String(q.id).padStart(2, "0");
    return [q.title, q.prompt, topicLabel, `Q${num}`]
      .join(" ")
      .toLowerCase()
      .includes(searchTerm);
  });

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(input.page ?? 1, 1), totalPages);
  const items = filtered.slice((page - 1) * pageSize, page * pageSize);

  return {
    topics,
    total,
    page,
    pageSize,
    totalPages,
    items,
  };
}

export function getProblemById(id: number): Problem | null {
  return bank.find((q) => q.id === id) ?? null;
}

export async function getDatabaseTables(db: Database) {
  const countMap = await getTableCounts(db);
  return TABLE_NAMES.map((name) => {
    const [description, columns] = schema[name];
    return {
      name,
      description,
      columns,
      rowCount: countMap.get(name) ?? 0,
    };
  });
}

export async function getDatabaseTableRows(
  db: Database,
  tableName: TableName,
  page = 1,
  pageSize = 12,
) {
  const [description, columns] = schema[tableName];
  const result = await queryTablePage(db, tableName, page, pageSize);
  return {
    table: tableName,
    description,
    columns,
    ...result,
  };
}
