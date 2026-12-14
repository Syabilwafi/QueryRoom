"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

import { DataTable } from "@/components/data-table";
import { useLab, useTerminal } from "@/components/lab-provider";
import { formatNumber } from "@/lib/lab-data";
import { TERMINAL_EXAMPLES } from "@/lib/pglite-engine";

const STATUS_LABELS = {
  idle: "Disconnected",
  connecting: "Loading database…",
  ready: "Connected",
  running: "Executing…",
  failed: "Disconnected",
} as const;

export default function TerminalPage() {
  const router = useRouter();
  const { apiConnected, engineMode, setEngineMode } = useLab();
  const {
    state,
    log,
    draft,
    setDraft,
    history,
    historyIndex,
    setHistoryIndex,
    recalledDraft,
    setRecalledDraft,
    hasRun,
    markInitialRun,
    executeTerminal,
    disconnectTerminal,
    resetTerminal,
  } = useTerminal();

  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const transcriptRef = useRef<HTMLDivElement | null>(null);
  const working = state === "connecting" || state === "running";

  // Preserve compatibility with legacy hash URLs from the standalone HTML file
  useEffect(() => {
    const hash = window.location.hash.slice(1);
    if (!hash || hash === "terminal") return;
    if (hash === "practice") router.replace("/practice");
    else if (hash === "database") router.replace("/database");
    else if (hash === "resources") router.replace("/downloads");
    else {
      const match = /^q\/(\d+)$/.exec(hash);
      if (match) router.replace(`/practice/${match[1]}`);
    }
  }, [router]);

  useEffect(() => {
    document.title = "PostgreSQL terminal · Queryroom";
  }, []);

  useEffect(() => {
    if (!hasRun) {
      markInitialRun();
      void executeTerminal("\\dt", true);
    }
  }, [executeTerminal, hasRun, markInitialRun]);

  useEffect(() => {
    if (transcriptRef.current) {
      transcriptRef.current.scrollTop = transcriptRef.current.scrollHeight;
    }
  }, [log, state]);

  const editInput = (value: string) => {
    setDraft(value);
    const el = inputRef.current;
    if (el) {
      el.focus();
      requestAnimationFrame(() => {
        el.setSelectionRange(value.length, value.length);
      });
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget;
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      void executeTerminal(draft);
      return;
    }
    if (
      e.key === "Enter" &&
      !e.shiftKey &&
      !draft.includes("\n") &&
      (/^\\/.test(draft.trim()) || /;\s*$/.test(draft))
    ) {
      e.preventDefault();
      void executeTerminal(draft);
      return;
    }
    if (
      e.altKey ||
      e.ctrlKey ||
      e.metaKey ||
      e.shiftKey ||
      el.selectionStart !== el.selectionEnd
    ) {
      return;
    }
    const before = draft.slice(0, el.selectionStart);
    const after = draft.slice(el.selectionEnd);
    if (e.key === "ArrowUp" && !before.includes("\n") && historyIndex > 0) {
      e.preventDefault();
      if (historyIndex === history.length) {
        setRecalledDraft(draft);
      }
      const nextIdx = historyIndex - 1;
      setHistoryIndex(nextIdx);
      editInput(history[nextIdx] ?? "");
    } else if (e.key === "ArrowDown" && !after.includes("\n") && historyIndex < history.length) {
      e.preventDefault();
      const nextIdx = historyIndex + 1;
      setHistoryIndex(nextIdx);
      editInput(history[nextIdx] ?? recalledDraft);
    }
  };

  return (
    <>
      <div className="pageIntro">
        <div className="eyebrow">Campus Festival Lab</div>
        <h1>PostgreSQL terminal</h1>
        <p>
          Query the festival database here. Your session keeps its changes as you browse the lab and
          starts fresh when you reload.
        </p>
      </div>

      <div className="terminalGrid">
        <section className="terminalBox" aria-label="SQL terminal">
          <div className="termBar">
            <strong>
              <span aria-hidden="true">&gt;_</span> campus_festival
            </strong>
            <span className="termStatus" role="status">
              {STATUS_LABELS[state]}
            </span>
          </div>

          <div
            ref={transcriptRef}
            className="termTranscript"
            tabIndex={0}
            aria-label="Terminal output"
          >
            {log.length === 0 ? (
              <p className="termEmpty">Query results appear here.</p>
            ) : (
              log.map((entry) => (
                <article key={entry.id} className="termEntry">
                  <div className="termCommand">
                    <span aria-hidden="true">›</span>
                    <code>{entry.line}</code>
                  </div>
                  {entry.error ? <p className="termError">{entry.error}</p> : null}
                  {entry.text ? <p className="termText">{entry.text}</p> : null}
                  {(entry.sets || []).map((set, idx) => (
                    <div key={idx}>
                      <DataTable cols={set.cols} rows={set.rows} />
                      <p className="termCaption">
                        {formatNumber(set.total)} row{set.total === 1 ? "" : "s"}
                        {set.total > 60 ? " · first 60 displayed" : ""}
                      </p>
                    </div>
                  ))}
                </article>
              ))
            )}
          </div>

          <div className="termCompose">
            <label htmlFor="termInput">SQL or terminal command</label>
            <textarea
              id="termInput"
              ref={inputRef}
              className="termInput"
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              placeholder="SELECT * FROM event LIMIT 5;"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                setHistoryIndex(history.length);
              }}
              onKeyDown={handleKeyDown}
            />
            <div className="actions">
              <button
                type="button"
                className="primary"
                disabled={working}
                onClick={() => {
                  void executeTerminal(draft);
                  inputRef.current?.focus();
                }}
              >
                Run command
              </button>
              {working ? (
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm("Stop the session and discard its SQL changes?")) {
                      disconnectTerminal(
                        "Session stopped. Your next command will use fresh festival data.",
                      );
                    }
                  }}
                >
                  Stop session
                </button>
              ) : null}
              <span className="termKeys">Ctrl / ⌘ + Enter</span>
            </div>
          </div>
        </section>

        <aside className="panel box termSide">
          <h3>Try a command</h3>
          <p className="small">Select a command to edit it, then run it.</p>
          <div className="termPresets">
            {TERMINAL_EXAMPLES.map(([label, cmd]) => (
              <button key={label} type="button" onClick={() => editInput(cmd)}>
                {label}
              </button>
            ))}
          </div>
          {apiConnected ? (
            <div>
              <label htmlFor="termEngine" className="label">
                Execution engine
              </label>
              <select
                id="termEngine"
                value={engineMode}
                onChange={(e) => setEngineMode(e.target.value as "pglite" | "api")}
              >
                <option value="pglite">Browser PGlite (isolated)</option>
                <option value="api">Supabase API (rolled back)</option>
              </select>
            </div>
          ) : null}
          <details>
            <summary>Session controls</summary>
            <p className="small">
              Clear the transcript with <code>\clear</code>. Resetting restores the original six
              tables and discards your terminal changes.
            </p>
            <button
              type="button"
              onClick={() => {
                if (
                  window.confirm(
                    "Restore the festival database and discard all terminal SQL changes?",
                  )
                ) {
                  resetTerminal();
                }
              }}
            >
              Reset database
            </button>
          </details>
          <Link href="/practice">Browse exam problems</Link>
        </aside>
      </div>
    </>
  );
}
