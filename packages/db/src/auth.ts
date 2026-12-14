import {
  createHmac,
  pbkdf2,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import { eq, sql } from "drizzle-orm";

import type { Database } from "./index";
import { appUsers, labProgress } from "./schema";

export type UserRole = "student" | "instructor";

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
}

interface JwtPayload {
  sub: string;
  email: string;
  name: string;
  role: UserRole;
  iat: number;
  exp: number;
}

const PBKDF2_ITERATIONS = 100_000;
const PBKDF2_KEYLEN = 32;
const PBKDF2_DIGEST = "sha256";

const deriveKey = promisify(pbkdf2);

export class DuplicateEmailError extends Error {}
export class InvalidCredentialsError extends Error {}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const derived = (await deriveKey(password, salt, PBKDF2_ITERATIONS, PBKDF2_KEYLEN, PBKDF2_DIGEST)).toString("hex");
  return `pbkdf2:${PBKDF2_ITERATIONS}:${salt}:${derived}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split(":");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const iterations = Number(parts[1]);
  const salt = parts[2];
  const expectedHex = parts[3];
  if (!Number.isFinite(iterations) || !salt || !expectedHex) return false;

  const actual = await deriveKey(password, salt, iterations, PBKDF2_KEYLEN, PBKDF2_DIGEST);
  const expected = Buffer.from(expectedHex, "hex");
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

function base64UrlDecode(input: string): string {
  const pad = input.length % 4 === 0 ? "" : "=".repeat(4 - (input.length % 4));
  return Buffer.from(input.replaceAll("-", "+").replaceAll("_", "/") + pad, "base64").toString(
    "utf8",
  );
}

export function getAuthSecret(): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("Configure AUTH_SECRET with at least 32 characters.");
  return secret;
}

export function signAuthToken(
  user: AuthUser,
  secret = getAuthSecret(),
  expiresInSeconds = 60 * 60 * 24 * 7,
): string {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = base64UrlEncode(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      name: user.fullName,
      role: user.role,
      iat: now,
      exp: now + expiresInSeconds,
    } satisfies JwtPayload),
  );
  const signature = base64UrlEncode(
    createHmac("sha256", secret).update(`${header}.${payload}`).digest(),
  );
  return `${header}.${payload}.${signature}`;
}

export function verifyAuthToken(token: string, secret = getAuthSecret()): AuthUser | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts;
  if (!header || !payload || !signature) return null;

  const expectedSig = base64UrlEncode(
    createHmac("sha256", secret).update(`${header}.${payload}`).digest(),
  );
  const actualBuf = Buffer.from(signature);
  const expectedBuf = Buffer.from(expectedSig);
  if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(actualBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(base64UrlDecode(payload)) as Partial<JwtPayload>;
    if (
      !parsed.sub ||
      !parsed.email ||
      !parsed.exp ||
      parsed.exp <= Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    const role: UserRole = parsed.role === "instructor" ? "instructor" : "student";
    return {
      id: parsed.sub,
      email: parsed.email,
      fullName: parsed.name || parsed.email,
      role,
    };
  } catch {
    return null;
  }
}

export async function registerUser(
  db: Database,
  input: { email: string; fullName: string; password: string },
): Promise<{ token: string; user: AuthUser }> {
  const email = input.email.trim().toLowerCase();
  const fullName = input.fullName.trim();
  const user: AuthUser = { id: randomUUID(), email, fullName, role: "student" };
  const token = signAuthToken(user);
  const inserted = await db.insert(appUsers).values({
    userId: user.id, email, fullName, role: user.role, passwordHash: await hashPassword(input.password),
  }).onConflictDoNothing({ target: appUsers.email }).returning({ id: appUsers.userId });
  if (!inserted.length) throw new DuplicateEmailError("An account with this email already exists.");
  return { token, user };
}

export async function loginUser(
  db: Database,
  input: { email: string; password: string },
): Promise<{ token: string; user: AuthUser }> {
  const email = input.email.trim().toLowerCase();
  const rows = await db
    .select()
    .from(appUsers)
    .where(eq(appUsers.email, email))
    .limit(1);

  const row = rows[0];
  if (!row || !(await verifyPassword(input.password, row.passwordHash))) {
    throw new InvalidCredentialsError("Invalid email or password.");
  }

  const role: UserRole = row.role === "instructor" ? "instructor" : "student";
  const user: AuthUser = {
    id: row.userId,
    email: row.email,
    fullName: row.fullName,
    role,
  };
  return { token: signAuthToken(user), user };
}

export async function resolveUserFromToken(db: Database, token: string): Promise<AuthUser | null> {
  const localUser = verifyAuthToken(token);
  if (localUser) {
    const [row] = await db.select({
      id: appUsers.userId, email: appUsers.email, fullName: appUsers.fullName, role: appUsers.role,
    }).from(appUsers).where(eq(appUsers.userId, localUser.id)).limit(1);
    if (!row) return null;
    return { ...row, role: row.role === "instructor" ? "instructor" : "student" };
  }

  // Optional Supabase Auth GoTrue token verification if SUPABASE_URL + SUPABASE_ANON_KEY are configured
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;
  if (supabaseUrl && supabaseAnonKey) {
    try {
      const res = await fetch(`${supabaseUrl.replace(/\/$/, "")}/auth/v1/user`, {
        headers: {
          apikey: supabaseAnonKey,
          Authorization: `Bearer ${token}`,
        },
      });
      if (!res.ok) return null;
      const sbUser = (await res.json()) as {
        id?: string;
        email?: string;
        user_metadata?: { full_name?: string };
        app_metadata?: { role?: string };
      };
      if (!sbUser.id || !sbUser.email) return null;
      const role: UserRole =
        sbUser.app_metadata?.role === "instructor"
          ? "instructor"
          : "student";
      return {
        id: sbUser.id,
        email: sbUser.email,
        fullName: sbUser.user_metadata?.full_name || sbUser.email,
        role,
      };
    } catch {
      return null;
    }
  }

  return null;
}

export async function getAdminOverview(db: Database) {
  const users = await db
    .select({
      userId: appUsers.userId,
      email: appUsers.email,
      fullName: appUsers.fullName,
      role: appUsers.role,
      createdAt: appUsers.createdAt,
    })
    .from(appUsers);

  const progressCounts = await db
    .select({
      workspaceId: labProgress.workspaceId,
      completedCount: sql<number>`count(*) filter (where ${labProgress.completed} = true)::int`,
      draftCount: sql<number>`count(*) filter (where ${labProgress.draftSql} <> '' or ${labProgress.notes} <> '')::int`,
    })
    .from(labProgress)
    .groupBy(labProgress.workspaceId);

  const statsMap = new Map(progressCounts.map((r) => [r.workspaceId, r]));

  return users.map((u) => {
    const stats = statsMap.get(u.userId);
    return {
      userId: u.userId,
      email: u.email,
      fullName: u.fullName,
      role: (u.role === "instructor" ? "instructor" : "student") as UserRole,
      createdAt: u.createdAt,
      completedCount: stats?.completedCount ?? 0,
      draftCount: stats?.draftCount ?? 0,
    };
  });
}

export async function updateUserRole(db: Database, userId: string, role: UserRole) {
  const updated = await db
    .update(appUsers)
    .set({ role })
    .where(eq(appUsers.userId, userId))
    .returning({
      userId: appUsers.userId,
      email: appUsers.email,
      fullName: appUsers.fullName,
      role: appUsers.role,
    });

  return updated[0] ?? null;
}
