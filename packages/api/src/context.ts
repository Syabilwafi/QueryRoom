import type { AuthUser, Database } from "@WebsiteBasdat/db";

export type Context = {
  db: Database;
  user: AuthUser | null;
};
