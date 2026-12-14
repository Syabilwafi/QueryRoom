import { resolveUserFromToken, type AuthUser } from "@WebsiteBasdat/db";
import type { NextFunction, Request, Response } from "express";

import { db } from "../services";

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthUser | null;
    }
  }
}

export function extractBearerToken(headerValue?: string | string[]): string | null {
  if (!headerValue || Array.isArray(headerValue)) return null;
  const match = /^Bearer\s+(.+)$/i.exec(headerValue.trim());
  return match?.[1]?.trim() || null;
}

export async function attachAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const token = extractBearerToken(req.headers.authorization);
    req.authUser = token ? await resolveUserFromToken(db, token) : null;
  } catch (err) {
    next(err);
    return;
  }
  next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.authUser) {
    res.status(401).json({
      ok: false,
      error: "Authentication required. Provide a valid Bearer token.",
    });
    return;
  }
  next();
}

export function requireRole(role: "instructor") {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.authUser) {
      res.status(401).json({
        ok: false,
        error: "Authentication required. Provide a valid Bearer token.",
      });
      return;
    }
    if (req.authUser.role !== role) {
      res.status(403).json({
        ok: false,
        error: `Forbidden. Requires ${role} role.`,
      });
      return;
    }
    next();
  };
}
