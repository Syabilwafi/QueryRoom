"use client";

import Link from "next/link";
import { notFound, useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { DataTable } from "@/components/data-table";
import { useLab } from "@/components/lab-provider";
import { checkApiProblemSql } from "@/lib/api-client";
import {
  bank,
  DIFFICULTY_LEVELS,
  expected,
  formatNumber,
  formatProblemNumber,
  schema,
  TABLE_NAMES,
  topics,
} from "@/lib/lab-data";
import {
  getEngineConfig,
  loadCampusDump,
  type QueryResultSet,
  type WorkerResponse,
} from "@/lib/pglite-engine";

interface RunOutputState {
  statusText?: string;
  errorMessage?: string;
  feedback?: string;
  feedbackMatch?: boolean;
  sets?: QueryResultSet[];
  executedCount?: number;
}

export default function ProblemDetailPage() {
  const params = useParams<{ id: string }>();
  const problemId = Number(params.id);
  const problem = Number.isInteger(problemId) ? bank.find((q) => q.id === problemId) : undefined;

  const {
    done,
    draft,
    notes,
    apiConnected,
    user,
    engineMode,
    setEngineMode,
    toggleDone,
    markDone,
    updateDraft,
    updateNote,
  } = useLab();

  const [busy, setBusy] = useState(false);
  const [output, setOutput] = useState<RunOutputState | null>(null);

  const workerRef = useRef<Worker | null>(null);
  const runIdRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const editorRef = useRef<HTMLTextAreaElement | null>(null);

  const stopWorker = useCallback(() => {
    runIdRef.current += 1;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    workerRef.current?.terminate();
    workerRef.current = null;
    setBusy(false);
  }, []);

  useEffect(() => {
    if (problem) {
      document.title = `${problem.title} · Queryroom`;
    }
    setOutput(null);
    return () => {
      stopWorker();
    };
  }, [problem, stopWorker]);

  if (!problem) {
    notFound();
  }

  const hasSQL = problem.mode !== "Written";
  const hasNotes = problem.mode !== "SQL";
  const currentDraft = draft[problem.id] ?? "";
  const currentNotes = notes[problem.id] ?? "";
  const isCompleted = Boolean(done[problem.id]);

  const runSQL = async () => {
    const sql = currentDraft.trim();
    if (!sql) {
      setOutput({ statusText: "Enter a query first." });
      editorRef.current?.focus();
      return;
    }

    setBusy(true);
    const token = ++runIdRef.current;

    if (apiConnected && engineMode === "api") {
      if (!user) {
        setBusy(false);
        setOutput({
          errorMessage:
            "Sign in at /login to execute SQL via the Supabase API, or switch to Browser PGlite.",
        });
        return;
      }
      setOutput({ statusText: "Running on Supabase API…" });
      try {
        const r = await checkApiProblemSql(problem.id, sql);
        if (token !== runIdRef.current) return;
        setBusy(false);

        if (!r.ok) {
          setOutput({ errorMessage: r.message || "PostgreSQL query failed." });
          return;
        }

        const match = r.check === "match";
        const feedback = match
          ? problem.mode === "Algebra"
            ? "SQL matches. Compare your algebra with the worked answer."
            : "Result matches the reference answer."
          : r.check || "";

        setOutput({
          feedback,
          feedbackMatch: match,
          sets: r.sets || [],
          executedCount: r.count ?? 0,
        });

        if (match && problem.mode === "SQL") {
          markDone(problem.id);
        }
      } catch (e) {
        if (token !== runIdRef.current) return;
        setBusy(false);
        setOutput({
          errorMessage: e instanceof Error ? e.message : "Backend API request failed.",
        });
      }
      return;
    }

    setOutput({
      statusText: workerRef.current
        ? "Running…"
        : "Preparing PostgreSQL and restoring the festival database…",
    });

    const fail = (message: string) => {
      if (token !== runIdRef.current) return;
      stopWorker();
      setOutput({ statusText: message });
    };

    try {
      const [{ entry, assets }, dump] = await Promise.all([
        Promise.resolve(getEngineConfig()),
        loadCampusDump(),
      ]);
      if (token !== runIdRef.current) return;

      if (!workerRef.current) {
        workerRef.current = new Worker(entry);
      }
      const w = workerRef.current;

      w.onerror = (e) =>
        fail(
          `Database engine could not start. ${
            e.message || "Try opening the website in a current browser."
          }`,
        );

      w.onmessage = ({ data: r }: MessageEvent<WorkerResponse>) => {
        if (token !== runIdRef.current) return;
        if (timerRef.current) {
          clearTimeout(timerRef.current);
          timerRef.current = null;
        }
        setBusy(false);

        if (!r.ok) {
          setOutput({ errorMessage: r.message || "PostgreSQL query failed." });
          return;
        }

        const match = r.check === "match";
        const feedback = match
          ? problem.mode === "Algebra"
            ? "SQL matches. Compare your algebra with the worked answer."
            : "Result matches the reference answer."
          : r.check || "";

        setOutput({
          feedback,
          feedbackMatch: match,
          sets: r.sets || [],
          executedCount: r.count ?? 0,
        });

        if (match && problem.mode === "SQL") {
          markDone(problem.id);
        }
      };

      timerRef.current = setTimeout(
        () => fail("Run timed out. The database was reset. Check your query and try again."),
        90000,
      );

      w.postMessage({
        assets,
        dump,
        query: sql,
        expected: expected[String(problem.id)],
      });
    } catch (e) {
      fail(`Database could not load. ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return (
    <>
      <div className="crumbs">
        <Link href="/practice">Problem bank</Link> / Q{formatProblemNumber(problem.id)}
      </div>

      <div className="detailGrid">
        <article className="panel box">
          <div className="eyebrow">{topics[problem.t]}</div>
          <h1>{problem.title}</h1>
          <div className="actions">
            <span className={`tag lv${problem.level}`}>{DIFFICULTY_LEVELS[problem.level]}</span>
            <span className="small">{problem.mode}</span>
          </div>
          <p className="prompt">{problem.prompt}</p>

          <details>
            <summary>Show hint</summary>
            <p>{problem.hint}</p>
          </details>

          <details>
            <summary>Schema reference</summary>
            {TABLE_NAMES.map((tableName) => (
              <p key={tableName} className="small">
                <b>{tableName}</b> ({schema[tableName][1].map((col) => col[0]).join(", ")})
              </p>
            ))}
          </details>

          <details>
            <summary>View worked answer</summary>
            <p>{problem.answer}</p>
            {problem.sql ? <pre>{problem.sql}</pre> : null}
          </details>
        </article>

        <section className="panel box">
          <h2>Your workspace</h2>

          {hasSQL ? (
            <>
              <div>
                <label htmlFor="editor" className="label">
                  SQL editor
                </label>
                <textarea
                  id="editor"
                  ref={editorRef}
                  className="editor"
                  spellCheck={false}
                  placeholder="Write your SQL here…"
                  value={currentDraft}
                  onChange={(e) => updateDraft(problem.id, e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                      e.preventDefault();
                      if (!busy) void runSQL();
                    }
                  }}
                />
              </div>

              <div className="actions">
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    if (busy) {
                      stopWorker();
                      setOutput({
                        statusText: "Run stopped. The next run starts with fresh data.",
                      });
                    } else {
                      void runSQL();
                    }
                  }}
                >
                  {busy ? "Stop run" : "Run SQL"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (
                      window.confirm(
                        "Reset SQL changes for this problem? Your draft and notes stay saved.",
                      )
                    ) {
                      stopWorker();
                      setOutput({ statusText: "Database reset. Ready for a fresh run." });
                    }
                  }}
                >
                  Reset database
                </button>
                {apiConnected ? (
                  <select
                    aria-label="SQL engine"
                    value={engineMode}
                    onChange={(e) => setEngineMode(e.target.value as "pglite" | "api")}
                  >
                    <option value="pglite">Browser PGlite</option>
                    <option value="api">Supabase API</option>
                  </select>
                ) : null}
              </div>

              <p className="small">
                Ctrl / ⌘ + Enter to run. Each exercise starts with a fresh database.
              </p>

              <div className="output" role="status">
                {output?.statusText ? <p>{output.statusText}</p> : null}
                {output?.errorMessage ? (
                  <>
                    <strong className="err">PostgreSQL error</strong>
                    <p>{output.errorMessage}</p>
                  </>
                ) : null}
                {output?.feedback ? (
                  <p className={output.feedbackMatch ? "good" : "err"}>
                    <b>{output.feedback}</b>
                  </p>
                ) : null}
                {output?.sets && output.sets.length > 0 ? (
                  output.sets.map((set, idx) => (
                    <div key={idx}>
                      <p className="small">
                        {formatNumber(set.total)} row{set.total === 1 ? "" : "s"}
                        {set.total > 60 ? " · first 60 shown" : ""}
                      </p>
                      <DataTable cols={set.cols} rows={set.rows} />
                    </div>
                  ))
                ) : output && !output.statusText && !output.errorMessage ? (
                  <p>
                    Executed {output.executedCount ?? 0} statement
                    {(output.executedCount ?? 0) === 1 ? "" : "s"}.
                  </p>
                ) : null}
              </div>
            </>
          ) : null}

          {hasNotes ? (
            <div>
              <label htmlFor="notes" className="label">
                {problem.mode === "Algebra"
                  ? "Relational algebra and reasoning"
                  : "Your reasoning and observations"}
              </label>
              <textarea
                id="notes"
                className="notepad"
                placeholder="Write your answer here…"
                value={currentNotes}
                onChange={(e) => updateNote(problem.id, e.target.value)}
              />
            </div>
          ) : null}

          <div className="actions">
            <button
              type="button"
              aria-pressed={isCompleted}
              onClick={() => toggleDone(problem.id)}
            >
              {isCompleted ? "✓ Completed · Undo" : "Mark as completed"}
            </button>
          </div>

          <p className="small">
            Drafts and completion are saved in this browser. SQL changes last until you leave this
            problem or reset it.
          </p>
        </section>
      </div>

      <div className="actions paging">
        {problem.id > 1 ? (
          <Link href={`/practice/${problem.id - 1}`}>Previous problem</Link>
        ) : (
          <span />
        )}
        {problem.id < bank.length ? (
          <Link href={`/practice/${problem.id + 1}`}>Next problem</Link>
        ) : (
          <Link href="/practice">Back to problem bank</Link>
        )}
      </div>
    </>
  );
}
