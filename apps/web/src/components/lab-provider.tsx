"use client";

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

import {
  type AuthUser,
  type AuthSessionResponse,
  TOKEN_STORAGE_KEY,
  SESSION_EXPIRED_EVENT,
  checkApiHealth,
  executeApiSql,
  fetchCurrentUser,
  getStoredAuthToken,
  loginAccount,
  registerAccount,
  setStoredAuthToken,
} from "@/lib/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { useWorkspaceProgress } from "./use-workspace-progress";
import {
  commandToSQL,
  getEngineConfig,
  loadCampusDump,
  type QueryResultSet,
  type WorkerResponse,
} from "@/lib/pglite-engine";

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
  const [apiConnected, setApiConnected] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const queryClient = useQueryClient();
  const generation = useRef(0);

  const reset = useCallback(() => {
    generation.current++;
    queryClient.clear();
    setUser(null);
  }, [queryClient]);

  useEffect(() => {
    let active = true;
    const restore = async () => {
      reset();
      const version = generation.current;
      const token = getStoredAuthToken();
      setAuthLoading(Boolean(token));
      if (!token) return;
      try {
        const { user: restored } = await fetchCurrentUser();
        if (active && generation.current === version && token === getStoredAuthToken()) setUser(restored);
      } catch {
        // A rejected token triggers the expiry event. Connection errors keep it for a retry.
      } finally {
        if (active && generation.current === version) setAuthLoading(false);
      }
    };
    const onStorage = (event: StorageEvent) => {
      if (!event.key || event.key === TOKEN_STORAGE_KEY) void restore();
    };
    const onExpired = () => { reset(); setAuthLoading(false); };
    void restore();
    void checkApiHealth().then((h) => {
      if (active) setApiConnected(h.ok && h.database === "connected");
    }).catch(() => { if (active) setApiConnected(false); });
    window.addEventListener("storage", onStorage);
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => {
      active = false;
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
    };
  }, [reset]);

  const acceptSession = async (request: Promise<AuthSessionResponse>) => {
    const version = ++generation.current;
    const session = await request;
    if (version !== generation.current) throw new Error("Your session changed. Please try again.");
    queryClient.clear();
    setStoredAuthToken(session.token);
    setUser(session.user);
    setApiConnected(true);
    setAuthLoading(false);
    return session.user;
  };
  const auth = {
    apiConnected, user, authLoading,
    signIn: (email: string, password: string) => acceptSession(loginAccount({ email, password })),
    signUp: (email: string, fullName: string, password: string) => acceptSession(registerAccount({ email, fullName, password })),
    signOut: () => { setStoredAuthToken(null); reset(); setAuthLoading(false); },
  };
  return <WorkspaceProvider key={user?.id ?? "guest"} auth={auth}>{children}</WorkspaceProvider>;
}

type AuthState = Pick<LabContextValue, "apiConnected" | "user" | "authLoading" | "signIn" | "signUp" | "signOut">;

function WorkspaceProvider({ auth, children }: { auth: AuthState; children: React.ReactNode }) {
  const { user } = auth;
  const { memory, storageStatus, updateMemory } = useWorkspaceProgress(user?.id);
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
        ...auth,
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
