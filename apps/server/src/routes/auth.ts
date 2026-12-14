import { Router } from "express";
import { loginUser, registerUser } from "@WebsiteBasdat/db";
import { z } from "zod";

import { requireAuth } from "../middleware/auth";
import { db } from "../services";

export const authRouter = Router();

const registerSchema = z.object({
  email: z.string().email("Enter a valid email address."),
  fullName: z.string().trim().min(2, "Full name must be at least 2 characters.").max(100),
  password: z.string().min(8, "Password must be at least 8 characters.").max(128),
});

const loginSchema = z.object({
  email: z.string().email("Enter a valid email address."),
  password: z.string().min(1, "Password is required."),
});

authRouter.post("/register", async (req, res, next) => {
  try {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid registration details.",
      });
      return;
    }
    const session = await registerUser(db, parsed.data);
    res.status(201).json({ ok: true, ...session });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Registration failed.";
    if (msg.includes("already exists")) {
      res.status(409).json({ ok: false, error: msg });
      return;
    }
    next(err);
  }
});

authRouter.post("/login", async (req, res, next) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid login details.",
      });
      return;
    }
    const session = await loginUser(db, parsed.data);
    res.json({ ok: true, ...session });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Invalid email or password.";
    if (msg.includes("Invalid email or password")) {
      res.status(401).json({ ok: false, error: msg });
      return;
    }
    next(err);
  }
});

authRouter.get("/me", requireAuth, (req, res) => {
  res.json({ ok: true, user: req.authUser });
});
