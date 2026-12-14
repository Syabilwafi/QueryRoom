import topicsJson from "@/data/topics.json";
import bankJson from "@/data/bank.json";
import schemaJson from "@/data/schema.json";
import expectedJson from "@/data/expected.json";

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
export type TableName = "track" | "venue" | "student" | "event" | "registration" | "attendance";
export type SchemaMap = Record<TableName, TableSchema>;
export type SeedDataMap = Record<TableName, Array<Array<string | number>>>;

export interface ExpectedOutput {
  columns: string[];
  rows: string[][];
}

export const topics: string[] = topicsJson;
export const bank: Problem[] = bankJson as Problem[];
export const schema: SchemaMap = schemaJson as SchemaMap;
export const expected: Record<string, ExpectedOutput> = expectedJson;

export const TABLE_NAMES = Object.keys(schema) as TableName[];
export const TOPIC_ICONS = ["⌘", "≡", "ƒ", "◇", "π", "↻"] as const;
export const DIFFICULTY_LEVELS = ["", "Foundation", "Applied", "Challenge"] as const;

export function formatProblemNumber(id: number): string {
  return String(id).padStart(2, "0");
}

export function formatNumber(n: number): string {
  return n.toLocaleString("en-US");
}
