"use client";

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

import {
  type AuthUser,
  checkApiHealth,
  executeApiSql,
  fetchApiProgress,
  fetchCurrentUser,
  getStoredAuthToken,
  loginAccount,
  registerAccount,
  saveApiProgress,
  setStoredAuthToken,
} from "@/lib/api-client";
import {
  commandToSQL,
  getEngineConfig,
  loadCampusDump,
  type QueryResultSet,
  type WorkerResponse,
} from "@/lib/pglite-engine";

const STORAGE_KEY = "queryroom.19019.v1";

interface StoredMemory {
  done: Record<number, boolean>;
  draft: Record<number, string>;
  notes: Record<number, string>;
}

export interface PracticeFilters {
  topic: number;
  level: string;
  status: string;
  search: string;
  page: number;
}

export type EngineMode = "pglite" | "api";

interface LabContextValue {
  done: Record<number, boolean>;
  draft: Record<number, string>;
  notes: Record<number, string>;
  storageStatus: "local" | "session";
  apiConnected: boolean;
  user: AuthUser | null;
  authLoading: boolean;
  signIn: (email: string, password: string) => Promise<AuthUser>;
  signUp: (email: string, fullName: string, password: string) => Promise<AuthUser>;
  signOut: () => void;
  engineMode: EngineMode;
  setEngineMode: (mode: EngineMode) => void;
  toggleDone: (id: number) => void;
  markDone: (id: number) => void;
  updateDraft: (id: number, value: string) => void;
  updateNote: (id: number, value: string) => void;
  filters: PracticeFilters;
  setFilters: React.Dispatch<React.SetStateAction<PracticeFilters>>;
}

export type TerminalState = "idle" | "connecting" | "ready" | "running" | "failed";

export interface TerminalEntry {
  id: number;
  line: string;
  error?: string;
  text?: string;
  sets?: QueryResultSet[];
}

interface TerminalContextValue {
  state: TerminalState;
  log: TerminalEntry[];
  draft: string;
  setDraft: React.Dispatch<React.SetStateAction<string>>;
  history: string[];
  historyIndex: number;
  setHistoryIndex: React.Dispatch<React.SetStateAction<number>>;
  recalledDraft: string;
  setRecalledDraft: React.Dispatch<React.SetStateAction<string>>;
  hasRun: boolean;
  markInitialRun: () => void;
  executeTerminal: (line: string, initial?: boolean) => Promise<void>;
  disconnectTerminal: (message?: string) => void;
  resetTerminal: () => void;
}

const LabContext = createContext<LabContextValue | null>(null);
const TerminalContext = createContext<TerminalContextValue | null>(null);

export function LabProvider({ children }: { children: React.ReactNode }) {
  const [memory, setMemory] = useState<StoredMemory>({ done: {}, draft: {}, notes: {} });
  const [hydrated, setHydrated] = useState(false);
  const [storageStatus, setStorageStatus] = useState<"local" | "session">("local");
  const [apiConnected, setApiConnected] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [engineMode, setEngineMode] = useState<EngineMode>("pglite");
  const [filters, setFilters] = useState<PracticeFilters>({
    topic: -1,
    level: "0",
    status: "all",
    search: "",
    page: 1,
  });

  const userRef = useRef<AuthUser | null>(null);
  userRef.current = user;
  const pendingSyncIdsRef = useRef<Set<number>>(new Set());
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestMemoryRef = useRef<StoredMemory>(memory);
  latestMemoryRef.current = memory;

  const syncRemoteProgressForUser = useCallback(async (userId: string) => {
    try {
      const remote = await fetchApiProgress(userId);
      setMemory((prev) => {
        const merged: StoredMemory = {
          done: { ...remote.done, ...prev.done },
          draft: { ...remote.draft, ...prev.draft },
          notes: { ...remote.notes, ...prev.notes },
        };
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
        } catch {
          // ignore storage errors
        }
        return merged;
      });
    } catch {
      // ignore remote sync error if table isn't initialized yet
    }
  }, []);

  useEffect(() => {
    let localMemory: StoredMemory = { done: {}, draft: {}, notes: {} };
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StoredMemory>;
        localMemory = {
          done: parsed.done || {},
          draft: parsed.draft || {},
          notes: parsed.notes || {},
        };
      }
    } catch {
      setStorageStatus("session");
    }
    setMemory(localMemory);
    setHydrated(true);

    let active = true;
    checkApiHealth()
      .then(async (health) => {
        if (!active) return;
        const connected = Boolean(health.ok && health.database === "connected");
        setApiConnected(connected);
        if (!connected) {
          setAuthLoading(false);
          return;
        }

        const token = getStoredAuthToken();
        if (!token) {
          setAuthLoading(false);
          return;
        }

        try {
          const me = await fetchCurrentUser();
          if (!active) return;
          setUser(me.user);
          await syncRemoteProgressForUser(me.user.id);
        } catch {
          setStoredAuthToken(null);
          if (active) setUser(null);
        } finally {
          if (active) setAuthLoading(false);
        }
      })
      .catch(() => {
        if (active) {
          setApiConnected(false);
          setAuthLoading(false);
        }
      });

    return () => {
      active = false;
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    };
  }, [syncRemoteProgressForUser]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const session = await loginAccount({ email, password });
      setStoredAuthToken(session.token);
      setUser(session.user);
      setApiConnected(true);
      await syncRemoteProgressForUser(session.user.id);
      return session.user;
    },
    [syncRemoteProgressForUser],
  );

  const signUp = useCallback(
    async (email: string, fullName: string, password: string) => {
      const session = await registerAccount({ email, fullName, password });
      setStoredAuthToken(session.token);
      setUser(session.user);
      setApiConnected(true);
      await syncRemoteProgressForUser(session.user.id);
      return session.user;
    },
    [syncRemoteProgressForUser],
  );

  const signOut = useCallback(() => {
    setStoredAuthToken(null);
    setUser(null);
    setEngineMode("pglite");
  }, []);

  const persist = useCallback((next: StoredMemory) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      setStorageStatus("session");
    }
  }, []);

  const scheduleRemoteSync = useCallback(
    (problemId: number) => {
      const activeUser = userRef.current;
      if (!apiConnected || !activeUser) return;
      pendingSyncIdsRef.current.add(problemId);
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
      syncTimerRef.current = setTimeout(() => {
        const currentUser = userRef.current;
        if (!currentUser) return;
        const ids = Array.from(pendingSyncIdsRef.current);
        pendingSyncIdsRef.current.clear();
        const mem = latestMemoryRef.current;
        const entries = ids.map((id) => ({
          problemId: id,
          completed: Boolean(mem.done[id]),
          draftSql: mem.draft[id] ?? "",
          notes: mem.notes[id] ?? "",
        }));
        void saveApiProgress(currentUser.id, entries).catch(() => undefined);
      }, 600);
    },
    [apiConnected],
  );

  const updateMemory = useCallback(
    (problemId: number, updater: (prev: StoredMemory) => StoredMemory) => {
      setMemory((prev) => {
        const next = updater(prev);
        if (hydrated) {
          persist(next);
        }
        return next;
      });
      scheduleRemoteSync(problemId);
    },
    [hydrated, persist, scheduleRemoteSync],
  );

  const toggleDone = useCallback(
    (id: number) => {
      updateMemory(id, (prev) => ({
        ...prev,
        done: { ...prev.done, [id]: !prev.done[id] },
      }));
    },
    [updateMemory],
  );

  const markDone = useCallback(
    (id: number) => {
      updateMemory(id, (prev) => ({
        ...prev,
        done: { ...prev.done, [id]: true },
      }));
    },
    [updateMemory],
  );

  const updateDraft = useCallback(
    (id: number, value: string) => {
      updateMemory(id, (prev) => ({
        ...prev,
        draft: { ...prev.draft, [id]: value },
      }));
    },
    [updateMemory],
  );

  const updateNote = useCallback(
    (id: number, value: string) => {
      updateMemory(id, (prev) => ({
        ...prev,
        notes: { ...prev.notes, [id]: value },
      }));
    },
    [updateMemory],
  );

  // Terminal session state (persists across route navigation)
  const [termState, setTermState] = useState<TerminalState>("idle");
  const [log, setLog] = useState<TerminalEntry[]>([]);
  const [termDraft, setTermDraft] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [recalledDraft, setRecalledDraft] = useState("");
  const [hasRun, setHasRun] = useState(false);

  const workerRef = useRef<Worker | null>(null);
  const versionRef = useRef(0);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const entryIdRef = useRef(1);
  const stateRef = useRef<TerminalState>("idle");
  stateRef.current = termState;
  const engineModeRef = useRef<EngineMode>(engineMode);
  engineModeRef.current = engineMode;

  const rememberEntry = useCallback((entry: Omit<TerminalEntry, "id">) => {
    const id = entryIdRef.current++;
    setLog((prev) => {
      const next = [...prev, { ...entry, id }];
      return next.length > 60 ? next.slice(next.length - 60) : next;
    });
  }, []);

  const disconnectTerminal = useCallback(
    (message?: string) => {
      versionRef.current += 1;
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
      workerRef.current?.terminate();
      workerRef.current = null;
      setTermState("idle");
      if (message) {
        rememberEntry({ line: "Session", text: message });
      }
    },
    [rememberEntry],
  );

  const executeTerminal = useCallback(
    async (rawLine: string, initial = false) => {
      const currentState = stateRef.current;
      if (currentState === "connecting" || currentState === "running" || !rawLine.trim()) {
        return;
      }
      const line = rawLine.trim();
      if (!initial) {
        setHistory((prev) => {
          const next = prev[prev.length - 1] === line ? prev : [...prev, line];
          const trimmed = next.length > 100 ? next.slice(next.length - 100) : next;
          setHistoryIndex(trimmed.length);
          return trimmed;
        });
        setRecalledDraft("");
        setTermDraft("");
      }

      if (line === "\\clear") {
        setLog([]);
        return;
      }

      if (line === "\\?") {
        rememberEntry({
          line,
          text:
            "\\dt lists tables. \\d name describes a relation. \\clear clears the display. " +
            "Run multiline PostgreSQL with Ctrl / ⌘ + Enter. Use ↑ and ↓ at the ends of the editor to recall commands.",
        });
        return;
      }

      let query: string;
      try {
        query = commandToSQL(line);
      } catch (e) {
        rememberEntry({ line, error: e instanceof Error ? e.message : String(e) });
        return;
      }

      const token = ++versionRef.current;

      if (engineModeRef.current === "api") {
        if (!userRef.current) {
          rememberEntry({
            line,
            error: "Sign in to run queries against the Supabase API, or switch to Browser PGlite.",
          });
          return;
        }
        setTermState("running");
        try {
          const r = await executeApiSql(line);
          if (token !== versionRef.current) return;
          setTermState("ready");
          const sets = r.sets || [];
          const count = r.count ?? 0;
          rememberEntry(
            r.ok
              ? {
                  line,
                  sets,
                  text: sets.length
                    ? ""
                    : `${count} statement${count === 1 ? "" : "s"} executed (rolled back on shared sandbox).`,
                }
              : { line, error: r.message || "Query error." },
          );
        } catch (e) {
          if (token !== versionRef.current) return;
          setTermState("failed");
          rememberEntry({
            line,
            error: e instanceof Error ? e.message : "Backend API request failed.",
          });
        }
        return;
      }

      const fresh = !workerRef.current;
      setTermState(fresh ? "connecting" : "running");

      const failure = (msg: string) => {
        if (token !== versionRef.current) return;
        disconnectTerminal();
        setTermState("failed");
        rememberEntry({
          line,
          error: `${msg} Run again to reconnect to the original festival data.`,
        });
      };

      try {
        let init: { assets?: ReturnType<typeof getEngineConfig>["assets"]; dump?: string } = {};
        if (fresh) {
          const backend = getEngineConfig();
          const dump = await loadCampusDump();
          if (token !== versionRef.current) return;
          workerRef.current = new Worker(backend.entry);
          init = { assets: backend.assets, dump };
        }
        const w = workerRef.current!;
        w.onerror = (e) => failure(e.message || "The PostgreSQL engine stopped.");
        w.onmessage = ({ data: r }: MessageEvent<WorkerResponse>) => {
          if (token !== versionRef.current) return;
          if (timeoutRef.current) {
            clearTimeout(timeoutRef.current);
            timeoutRef.current = null;
          }
          setTermState("ready");
          const sets = r.sets || [];
          const count = r.count ?? 0;
          rememberEntry(
            r.ok
              ? {
                  line,
                  sets,
                  text: sets.length
                    ? ""
                    : `${count} statement${count === 1 ? "" : "s"} executed.`,
                }
              : { line, error: r.message || "Query error." },
          );
        };
        timeoutRef.current = setTimeout(
          () => failure("Query timed out and the session ended."),
          90000,
        );
        w.postMessage({ ...init, query });
      } catch (e) {
        failure(e instanceof Error ? e.message : String(e));
      }
    },
    [disconnectTerminal, rememberEntry],
  );

  const resetTerminal = useCallback(() => {
    disconnectTerminal();
    setLog([]);
    void executeTerminal("\\dt", true);
  }, [disconnectTerminal, executeTerminal]);

  const markInitialRun = useCallback(() => {
    setHasRun(true);
  }, []);

  useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      workerRef.current?.terminate();
    };
  }, []);

  return (
    <LabContext.Provider
      value={{
        done: memory.done,
        draft: memory.draft,
        notes: memory.notes,
        storageStatus,
        apiConnected,
        user,
        authLoading,
        signIn,
        signUp,
        signOut,
        engineMode,
        setEngineMode,
        toggleDone,
        markDone,
        updateDraft,
        updateNote,
        filters,
        setFilters,
      }}
    >
      <TerminalContext.Provider
        value={{
          state: termState,
          log,
          draft: termDraft,
          setDraft: setTermDraft,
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
        }}
      >
        {children}
      </TerminalContext.Provider>
    </LabContext.Provider>
  );
}

export function useLab() {
  const ctx = useContext(LabContext);
  if (!ctx) throw new Error("useLab must be used within LabProvider");
  return ctx;
}

export function useTerminal() {
  const ctx = useContext(TerminalContext);
  if (!ctx) throw new Error("useTerminal must be used within LabProvider");
  return ctx;
}
