import { Router } from "express";
import { getAdminOverview, updateUserRole } from "@WebsiteBasdat/db";
import { z } from "zod";

import { requireRole } from "../middleware/auth";
import { db } from "../services";

export const adminRouter = Router();

const setRoleSchema = z.object({
  role: z.enum(["student", "instructor"]),
});

adminRouter.use(requireRole("instructor"));

adminRouter.get("/overview", async (_req, res, next) => {
  try {
    const users = await getAdminOverview(db);
    res.json({ ok: true, users });
  } catch (err) {
    next(err);
  }
});

adminRouter.put("/users/:userId/role", async (req, res, next) => {
  try {
    const parsed = setRoleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid role.",
      });
      return;
    }

    const userId = req.params.userId ?? "";
    if (userId === req.authUser!.id) {
      res.status(400).json({ ok: false, error: "You cannot change your own role." });
      return;
    }
    const updated = await updateUserRole(db, userId, parsed.data.role);
    if (!updated) {
      res.status(404).json({ ok: false, error: "User not found." });
      return;
    }

    res.json({ ok: true, user: updated });
  } catch (err) {
    next(err);
  }
});
