import { Router } from "express";
import {
  executeSandboxedSql,
  expected,
  getProblemById,
  listProblems,
} from "@WebsiteBasdat/api/lib/lab-service";
import { z } from "zod";

import { requireAuth } from "../middleware/auth";
import { db } from "../services";

export const problemsRouter = Router();

const checkBodySchema = z.object({
  query: z.string().min(1, "Query is required"),
});

problemsRouter.get("/", (req, res) => {
  const topic = req.query.topic !== undefined ? Number(req.query.topic) : undefined;
  const level = req.query.level !== undefined ? Number(req.query.level) : undefined;
  const page = req.query.page !== undefined ? Number(req.query.page) : undefined;
  const pageSize = req.query.pageSize !== undefined ? Number(req.query.pageSize) : undefined;
  const search = typeof req.query.search === "string" ? req.query.search : undefined;

  const result = listProblems({
    topic: Number.isFinite(topic) ? topic : undefined,
    level: Number.isFinite(level) ? level : undefined,
    page: Number.isFinite(page) ? page : undefined,
    pageSize: Number.isFinite(pageSize) ? pageSize : undefined,
    search,
  });

  res.json(result);
});

problemsRouter.get("/:id", (req, res) => {
  const id = Number(req.params.id);
  const problem = Number.isInteger(id) ? getProblemById(id) : null;
  if (!problem) {
    res.status(404).json({ error: "Problem not found" });
    return;
  }
  res.json({ problem });
});

problemsRouter.post("/:id/check", requireAuth, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const problem = Number.isInteger(id) ? getProblemById(id) : null;
    if (!problem) {
      res.status(404).json({ error: "Problem not found" });
      return;
    }

    const parsed = checkBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: parsed.error.issues[0]?.message ?? "Invalid body" });
      return;
    }

    const result = await executeSandboxedSql(db, parsed.data.query, expected[String(problem.id)]);
    res.json(result);
  } catch (err) {
    next(err);
  }
});
