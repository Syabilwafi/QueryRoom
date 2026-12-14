import { Router } from "express";
import {
  getDatabaseTableRows,
  getDatabaseTables,
  isTableName,
} from "@WebsiteBasdat/api/lib/lab-service";

import { db } from "../services";

export const databaseRouter = Router();

databaseRouter.get("/tables", async (_req, res, next) => {
  try {
    const tables = await getDatabaseTables(db);
    res.json({ tables });
  } catch (err) {
    next(err);
  }
});

databaseRouter.get("/tables/:table", async (req, res, next) => {
  try {
    const tableName = req.params.table ?? "";
    if (!isTableName(tableName)) {
      res.status(400).json({ error: `Unknown table: ${tableName}` });
      return;
    }

    const page = Number(req.query.page ?? 1) || 1;
    const pageSize = Number(req.query.pageSize ?? 12) || 12;
    const result = await getDatabaseTableRows(db, tableName, page, pageSize);
    res.json(result);
  } catch (err) {
    next(err);
  }
});
