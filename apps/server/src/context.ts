import type { CreateExpressContextOptions } from "@trpc/server/adapters/express";
import type { Context as ApiContext } from "@WebsiteBasdat/api/context";
import { db } from "./services";

export async function createContext(opts: CreateExpressContextOptions): Promise<ApiContext> {
  return {
    db,
    user: opts.req.authUser ?? null,
  };
}

export type Context = Awaited<ReturnType<typeof createContext>>;
