import { Router } from "express";
import { executeSandboxedSql } from "@WebsiteBasdat/api/lib/lab-service";
import { z } from "zod";

import { requireAuth } from "../middleware/auth";
import { db } from "../services";

export const sqlRouter = Router();

const executeSchema = z.object({
  query: z.string().min(1, "Enter a query first."),
});

sqlRouter.post("/execute", requireAuth, async (req, res, next) => {
  try {
    const parsed = executeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: parsed.error.issues[0]?.message ?? "Invalid query" });
      return;
    }

    const result = await executeSandboxedSql(db, parsed.data.query);
    res.json(result);
  } catch (err) {
    next(err);
  }
});
