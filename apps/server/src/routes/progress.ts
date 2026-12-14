import { Router } from "express";
import {
  getWorkspaceProgress,
  upsertWorkspaceProgress,
} from "@WebsiteBasdat/api/lib/lab-service";
import { z } from "zod";

import { db } from "../services";

export const progressRouter = Router();

const workspaceIdSchema = z.string().min(1).max(120);

const upsertSchema = z.object({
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
});

progressRouter.get("/:workspaceId", async (req, res, next) => {
  try {
    const parsedId = workspaceIdSchema.safeParse(req.params.workspaceId);
    if (!parsedId.success) {
      res.status(400).json({ error: "Invalid workspaceId" });
      return;
    }

    const result = await getWorkspaceProgress(db, parsedId.data);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

progressRouter.put("/:workspaceId", async (req, res, next) => {
  try {
    const parsedId = workspaceIdSchema.safeParse(req.params.workspaceId);
    if (!parsedId.success) {
      res.status(400).json({ error: "Invalid workspaceId" });
      return;
    }

    const parsedBody = upsertSchema.safeParse(req.body);
    if (!parsedBody.success) {
      res.status(400).json({ error: parsedBody.error.issues[0]?.message ?? "Invalid payload" });
      return;
    }

    const result = await upsertWorkspaceProgress(db, parsedId.data, parsedBody.data.entries);
    res.json(result);
  } catch (err) {
    next(err);
  }
});
