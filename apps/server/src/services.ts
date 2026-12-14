import { createDb } from "@WebsiteBasdat/db";

import { ENV } from "./env.server";

export const db = createDb(ENV);
