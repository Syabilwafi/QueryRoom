import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { publicProcedure, router } from "../index";
import {
  executeSandboxedSql,
  expected,
  getDatabaseTableRows,
  getDatabaseTables,
  getProblemById,
  getWorkspaceProgress,
  isTableName,
  listProblems,
  upsertWorkspaceProgress,
} from "../lib/lab-service";

const tableNameSchema = z.enum([
  "track",
  "venue",
  "student",
  "event",
  "registration",
  "attendance",
]);

export const appRouter = router({
  healthCheck: publicProcedure.query(async ({ ctx }) => {
    try {
      await ctx.db.$pool.query("SELECT 1");
      return { ok: true, database: "connected" as const };
    } catch {
      return { ok: true, database: "disconnected" as const };
    }
  }),

  database: router({
    tables: publicProcedure.query(async ({ ctx }) => {
      return getDatabaseTables(ctx.db);
    }),
    rows: publicProcedure
      .input(
        z.object({
          table: tableNameSchema,
          page: z.number().int().min(1).default(1),
          pageSize: z.number().int().min(1).max(100).default(12),
        }),
      )
      .query(async ({ ctx, input }) => {
        if (!isTableName(input.table)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Invalid table name" });
        }
        return getDatabaseTableRows(ctx.db, input.table, input.page, input.pageSize);
      }),
  }),

  problems: router({
    list: publicProcedure
      .input(
        z
          .object({
            topic: z.number().int().min(-1).max(5).optional(),
            level: z.number().int().min(0).max(3).optional(),
            search: z.string().optional(),
            page: z.number().int().min(1).optional(),
            pageSize: z.number().int().min(1).max(36).optional(),
          })
          .optional(),
      )
      .query(({ input }) => {
        return listProblems(input ?? {});
      }),

    byId: publicProcedure
      .input(z.object({ id: z.number().int().min(1) }))
      .query(({ input }) => {
        const problem = getProblemById(input.id);
        if (!problem) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Problem not found" });
        }
        return problem;
      }),

    checkSql: publicProcedure
      .input(
        z.object({
          id: z.number().int().min(1),
          query: z.string().min(1),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const problem = getProblemById(input.id);
        if (!problem) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Problem not found" });
        }
        return executeSandboxedSql(ctx.db, input.query, expected[String(problem.id)]);
      }),
  }),

  sql: router({
    execute: publicProcedure
      .input(z.object({ query: z.string().min(1) }))
      .mutation(async ({ ctx, input }) => {
        return executeSandboxedSql(ctx.db, input.query);
      }),
  }),

  progress: router({
    get: publicProcedure
      .input(z.object({ workspaceId: z.string().min(1).max(120) }))
      .query(async ({ ctx, input }) => {
        return getWorkspaceProgress(ctx.db, input.workspaceId);
      }),

    upsert: publicProcedure
      .input(
        z.object({
          workspaceId: z.string().min(1).max(120),
          entries: z
            .array(
              z.object({
                problemId: z.number().int().min(1).max(36),
                completed: z.boolean(),
                draftSql: z.string().max(20_000),
                notes: z.string().max(20_000),
              }),
            )
            .max(36),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        return upsertWorkspaceProgress(ctx.db, input.workspaceId, input.entries);
      }),
  }),
});

export type AppRouter = typeof appRouter;
