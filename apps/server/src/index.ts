import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { appRouter } from "@WebsiteBasdat/api/routers/index";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";

import { createContext } from "./context";
import { ENV } from "./env.server";
import { attachAuth } from "./middleware/auth";
import { adminRouter } from "./routes/admin";
import { authRouter } from "./routes/auth";
import { databaseRouter } from "./routes/database";
import { healthRouter } from "./routes/health";
import { problemsRouter } from "./routes/problems";
import { progressRouter } from "./routes/progress";
import { sqlRouter } from "./routes/sql";
import { db } from "./services";

const allowedOrigins = ENV.CORS_ORIGIN.split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const app = express();
app.set("trust proxy", 1);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes("*") || allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error(`Origin ${origin} not allowed by CORS`));
    },
    methods: ["GET", "POST", "PUT", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "apikey", "x-client-info"],
  }),
);

app.use(express.json({ limit: "1mb" }));
app.use(attachAuth);

app.use(
  "/trpc",
  createExpressMiddleware({
    router: appRouter,
    createContext,
  }),
);

app.use("/", healthRouter);
app.use("/api/auth", authRouter);
app.use("/api/admin", adminRouter);
app.use("/api/database", databaseRouter);
app.use("/api/problems", problemsRouter);
app.use("/api/sql", sqlRouter);
app.use("/api/progress", progressRouter);

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error("Unhandled API error:", err instanceof Error ? err.name : "Unknown error");
  res.status(500).json({ ok: false, error: "Internal server error" });
});

const port = Number(process.env.PORT) || 3000;
const server = app.listen(port, () => {
  console.log(`Server is running on http://localhost:${port}`);
});

function shutdown(signal: string) {
  console.log(`Received ${signal}, shutting down gracefully...`);
  server.close(() => {
    void Promise.all([db.$pool.end(), db.$sandboxPool?.end()]).finally(() => process.exit(0));
  });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
