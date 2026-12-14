import { Router } from "express";

import { db } from "../services";

export const healthRouter = Router();

healthRouter.get("/", (_req, res) => {
  res.status(200).json({
    ok: true,
    service: "campus-festival-api",
    endpoints: {
      health: "/health",
      trpc: "/trpc",
      auth: "/api/auth",
      admin: "/api/admin",
      database: "/api/database/tables",
      problems: "/api/problems",
      sql: "/api/sql/execute",
      progress: "/api/progress/:workspaceId",
    },
  });
});

healthRouter.get("/health", async (_req, res) => {
  try {
    await db.$pool.query("SELECT 1");
    res.status(200).json({
      ok: true,
      database: "connected",
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    res.status(503).json({
      ok: false,
      database: "disconnected",
      error: err instanceof Error ? err.message : "Database unavailable",
      timestamp: new Date().toISOString(),
    });
  }
});
