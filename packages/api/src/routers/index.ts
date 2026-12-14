import { TRPCError } from "@trpc/server";
import {
  DuplicateEmailError,
  InvalidCredentialsError,
  getAdminOverview,
  loginUser,
  registerUser,
  updateUserRole,
} from "@WebsiteBasdat/db";
import { z } from "zod";

import {
  instructorProcedure,
  protectedProcedure,
  publicProcedure,
  router,
} from "../index";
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

function assertWorkspaceAccess(userId: string, role: string, workspaceId: string) {
  if (role !== "instructor" && workspaceId !== userId) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "You can only access your own workspace progress.",
    });
  }
}

export const appRouter = router({
  healthCheck: publicProcedure.query(async ({ ctx }) => {
    try {
      await ctx.db.$pool.query("SELECT 1");
      return { ok: true, database: "connected" as const };
    } catch {
      return { ok: true, database: "disconnected" as const };
    }
  }),

  auth: router({
    register: publicProcedure
      .input(
        z.object({
          email: z.string().trim().email(),
          fullName: z.string().trim().min(2).max(100),
          password: z.string().min(8).max(128),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        try {
          return await registerUser(ctx.db, input);
        } catch (err) {
          if (!(err instanceof DuplicateEmailError)) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
          throw new TRPCError({
            code: "CONFLICT",
            message: err.message,
          });
        }
      }),

    login: publicProcedure
      .input(
        z.object({
          email: z.string().trim().email(),
          password: z.string().min(1).max(128),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        try {
          return await loginUser(ctx.db, input);
        } catch (err) {
          if (!(err instanceof InvalidCredentialsError)) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
          throw new TRPCError({
            code: "UNAUTHORIZED",
            message: err.message,
          });
        }
      }),

    me: protectedProcedure.query(({ ctx }) => {
      return { user: ctx.user };
    }),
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

    checkSql: protectedProcedure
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
    execute: protectedProcedure
      .input(z.object({ query: z.string().min(1) }))
      .mutation(async ({ ctx, input }) => {
        return executeSandboxedSql(ctx.db, input.query);
      }),
  }),

  progress: router({
    get: protectedProcedure
      .input(z.object({ workspaceId: z.string().min(1).max(120) }))
      .query(async ({ ctx, input }) => {
        assertWorkspaceAccess(ctx.user.id, ctx.user.role, input.workspaceId);
        return getWorkspaceProgress(ctx.db, input.workspaceId);
      }),

    upsert: protectedProcedure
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
        assertWorkspaceAccess(ctx.user.id, ctx.user.role, input.workspaceId);
        return upsertWorkspaceProgress(ctx.db, input.workspaceId, input.entries);
      }),
  }),

  admin: router({
    overview: instructorProcedure.query(async ({ ctx }) => {
      return { users: await getAdminOverview(ctx.db) };
    }),

    setUserRole: instructorProcedure
      .input(
        z.object({
          userId: z.string().min(1),
          role: z.enum(["student", "instructor"]),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        if (ctx.user.id === input.userId) throw new TRPCError({ code: "BAD_REQUEST", message: "You cannot change your own role." });
        const updated = await updateUserRole(ctx.db, input.userId, input.role);
        if (!updated) {
          throw new TRPCError({ code: "NOT_FOUND", message: "User not found" });
        }
        return { user: updated };
      }),
  }),
});

export type AppRouter = typeof appRouter;
