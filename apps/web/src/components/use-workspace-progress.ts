"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { fetchApiProgress, getStoredAuthToken, saveApiProgress } from "@/lib/api-client";

interface Progress {
  done: Record<number, boolean>;
  draft: Record<number, string>;
  notes: Record<number, string>;
}

const empty = (): Progress => ({ done: {}, draft: {}, notes: {} });
const guestKey = "queryroom.19019.v1";

// The provider remounts this hook when the session changes.
export function useWorkspaceProgress(userId?: string) {
  const key = userId ? `${guestKey}.user.${userId}` : guestKey;
  const [memory, setMemory] = useState<Progress>(empty);
  const [storageStatus, setStorageStatus] = useState<"local" | "session">("local");
  const current = useRef(memory);
  const dirty = useRef(new Set<number>());
  const schedule = useRef<() => void>(() => {});

  const persist = useCallback(() => {
    try {
      localStorage.setItem(key, JSON.stringify({ ...current.current, pending: [...dirty.current] }));
    } catch {
      setStorageStatus("session");
    }
  }, [key]);

  useEffect(() => {
    try {
      const cached = JSON.parse(localStorage.getItem(key) || "{}");
      current.current = { done: cached.done || {}, draft: cached.draft || {}, notes: cached.notes || {} };
      dirty.current = new Set(cached.pending || []);
      setMemory(current.current);
    } catch {
      setStorageStatus("session");
    }
    if (!userId) return;

    let active = true;
    let loading = true;
    let saving = false;
    let timer: ReturnType<typeof setTimeout>;
    const token = getStoredAuthToken();
    const ownsSession = () => active && token !== null && getStoredAuthToken() === token;
    async function flush() {
      if (!ownsSession() || loading || saving || !dirty.current.size) return;
      saving = true;
      const ids = [...dirty.current];
      const snapshot = current.current;
      const entries = ids.map((id) => ({
        problemId: id,
        completed: !!snapshot.done[id],
        draftSql: snapshot.draft[id] ?? "",
        notes: snapshot.notes[id] ?? "",
      }));
      let retryDelay = 600;
      try {
        await saveApiProgress(userId!, entries);
        if (!ownsSession()) return;
        for (const { problemId: id } of entries) {
          const latest = current.current;
          if (latest.done[id] === snapshot.done[id] && latest.draft[id] === snapshot.draft[id] && latest.notes[id] === snapshot.notes[id]) {
            dirty.current.delete(id);
          }
        }
        persist();
      } catch {
        retryDelay = 10000;
      } finally {
        saving = false;
        if (ownsSession() && dirty.current.size) {
          clearTimeout(timer);
          timer = setTimeout(flush, retryDelay);
        }
      }
    }

    schedule.current = () => {
      clearTimeout(timer);
      timer = setTimeout(flush, 600);
    };
    void fetchApiProgress(userId).then((remote) => {
      if (!ownsSession()) return;
      const next: Progress = { done: remote.done, draft: remote.draft, notes: remote.notes };
      for (const id of dirty.current) {
        next.done[id] = !!current.current.done[id];
        next.draft[id] = current.current.draft[id] ?? "";
        next.notes[id] = current.current.notes[id] ?? "";
      }
      current.current = next;
      setMemory(next);
      persist();
    }).catch(() => {
      // The account's cached work stays available while the API is offline.
    }).finally(() => {
      loading = false;
      if (ownsSession()) void flush();
    });
    return () => {
      active = false;
      clearTimeout(timer);
      schedule.current = () => {};
    };
  }, [key, persist, userId]);

  const updateMemory = useCallback((id: number, update: (previous: Progress) => Progress) => {
    current.current = update(current.current);
    if (userId) dirty.current.add(id);
    setMemory(current.current);
    persist();
    schedule.current();
  }, [persist, userId]);

  return { memory, storageStatus, updateMemory };
}
