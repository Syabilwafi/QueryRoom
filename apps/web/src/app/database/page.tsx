"use client";

import { useEffect, useState } from "react";

import { DataTable } from "@/components/data-table";
import { useLab } from "@/components/lab-provider";
import { fetchApiTableRows } from "@/lib/api-client";
import {
  formatNumber,
  schema,
  type SeedDataMap,
  TABLE_NAMES,
  type TableName,
} from "@/lib/lab-data";

const ROWS_PER_PAGE = 12;

let seedDataPromise: Promise<SeedDataMap> | null = null;

function loadSeedData(): Promise<SeedDataMap> {
  if (!seedDataPromise) {
    seedDataPromise = fetch("/data/seed-data.json").then((res) => {
      if (!res.ok) {
        seedDataPromise = null;
        throw new Error("Failed to load seed data");
      }
      return res.json() as Promise<SeedDataMap>;
    });
  }
  return seedDataPromise;
}

export default function DatabasePage() {
  const { apiConnected } = useLab();
  const [selectedTable, setSelectedTable] = useState<TableName>("event");
  const [tablePage, setTablePage] = useState(0);
  const [seedData, setSeedData] = useState<SeedDataMap | null>(null);
  const [remotePage, setRemotePage] = useState<{
    table: TableName;
    page: number;
    total: number;
    rows: string[][];
  } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    document.title = "Festival schema · Queryroom";
  }, []);

  useEffect(() => {
    let active = true;
    setLoadError(null);

    if (apiConnected) {
      fetchApiTableRows(selectedTable, tablePage + 1, ROWS_PER_PAGE)
        .then((res) => {
          if (!active) return;
          if (res.total > 0) {
            setRemotePage({
              table: selectedTable,
              page: tablePage,
              total: res.total,
              rows: res.rows,
            });
            return;
          }
          // Fall back to bundled static seed data if remote DB isn't seeded yet
          return loadSeedData().then((data) => {
            if (active) {
              setRemotePage(null);
              setSeedData(data);
            }
          });
        })
        .catch(() => {
          if (!active) return;
          loadSeedData()
            .then((data) => {
              if (active) {
                setRemotePage(null);
                setSeedData(data);
              }
            })
            .catch((err) => {
              if (active) setLoadError(err instanceof Error ? err.message : "Failed to load rows.");
            });
        });
    } else {
      loadSeedData()
        .then((data) => {
          if (active) setSeedData(data);
        })
        .catch((err) => {
          if (active) setLoadError(err instanceof Error ? err.message : "Failed to load rows.");
        });
    }

    return () => {
      active = false;
    };
  }, [apiConnected, selectedTable, tablePage]);

  const [description, columns] = schema[selectedTable];
  const colNames = columns.map((c) => c[0]);
  const start = tablePage * ROWS_PER_PAGE;

  const usingRemote = remotePage !== null && remotePage.table === selectedTable && remotePage.page === tablePage;
  const totalRows = usingRemote ? remotePage.total : seedData ? seedData[selectedTable].length : 0;
  const displayRows = usingRemote
    ? remotePage.rows
    : seedData
      ? seedData[selectedTable].slice(start, start + ROWS_PER_PAGE)
      : [];
  const isReady = usingRemote || seedData !== null;

  return (
    <>
      <div className="pageIntro">
        <div className="eyebrow">Database explorer</div>
        <h1>Festival schema</h1>
        <p>
          Explore all 9,312 seeded rows. Times are local to Jakarta. Fees are in Indonesian rupiah.
        </p>
      </div>

      <div className="tableNav" aria-label="Choose table">
        {TABLE_NAMES.map((tableName) => (
          <button
            key={tableName}
            type="button"
            className={tableName === selectedTable ? "selected" : undefined}
            aria-pressed={tableName === selectedTable}
            onClick={() => {
              setSelectedTable(tableName);
              setTablePage(0);
            }}
          >
            {tableName}
          </button>
        ))}
      </div>

      <div className="panel box">
        <div className="titleLine">
          <h2>{selectedTable}</h2>
          <span className="tag lv1">
            {isReady ? `${formatNumber(totalRows)} rows` : "Loading…"}
          </span>
        </div>

        <p>{description}</p>

        <DataTable
          cols={["Column", "Type and constraints", "Meaning"]}
          rows={columns}
          className="schemaAttr"
        />

        {selectedTable === "registration" ? (
          <p className="small">Unique pair: (event_id, student_id).</p>
        ) : null}

        <h3>Seed data</h3>

        {loadError ? (
          <p className="err">{loadError}</p>
        ) : !isReady ? (
          <p className="small">Loading seeded rows…</p>
        ) : (
          <>
            <DataTable cols={colNames} rows={displayRows} />
            <div className="actions paging">
              <button
                type="button"
                disabled={start === 0}
                onClick={() => setTablePage((p) => Math.max(0, p - 1))}
              >
                Previous
              </button>
              <span className="small">
                Rows {start + 1}–{Math.min(start + ROWS_PER_PAGE, totalRows)} of{" "}
                {formatNumber(totalRows)}
              </span>
              <button
                type="button"
                disabled={start + ROWS_PER_PAGE >= totalRows}
                onClick={() => setTablePage((p) => p + 1)}
              >
                Next
              </button>
            </div>
          </>
        )}
      </div>
    </>
  );
}
