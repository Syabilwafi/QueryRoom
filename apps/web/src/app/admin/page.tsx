"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { useLab } from "@/components/lab-provider";
import {
  type AdminUserSummary,
  fetchAdminOverview,
  updateAdminUserRole,
  type UserRole,
} from "@/lib/api-client";

export default function AdminPage() {
  const { user, authLoading } = useLab();
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminOverview();
      setUsers(res.users);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load admin overview.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    document.title = "Instructor overview | QueryRoom";
    if (user?.role === "instructor") {
      void loadOverview();
    }
  }, [loadOverview, user]);

  const handleRoleChange = async (userId: string, nextRole: UserRole) => {
    setUpdatingId(userId);
    setError(null);
    try {
      await updateAdminUserRole(userId, nextRole);
      setUsers((prev) =>
        prev.map((u) => (u.userId === userId ? { ...u, role: nextRole } : u)),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update user role.");
    } finally {
      setUpdatingId(null);
    }
  };

  if (authLoading) {
    return (
      <div className="panel box">
        <p className="small">Checking authorization…</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="panel box">
        <div className="eyebrow">401 Unauthorized</div>
        <h2>Sign in required</h2>
        <p className="muted">You need an instructor account to view this page.</p>
        <div className="actions">
          <Link href="/login" className="primary">
            Go to Sign in
          </Link>
        </div>
      </div>
    );
  }

  if (user.role !== "instructor") {
    return (
      <div className="panel box">
        <div className="eyebrow">403 Forbidden</div>
        <h2>Instructor access required</h2>
        <p className="muted">
          Signed in as <b>{user.email}</b> ({user.role}). Only instructor accounts can manage roles
          and view cohort progress.
        </p>
        <div className="actions">
          <Link href="/practice" className="primary">
            Back to Practice
          </Link>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="pageIntro">
        <h1>Instructor overview</h1>
        <p>Monitor student completion across all 36 problems and manage user roles.</p>
      </div>

      <div className="panel box">
        <div className="titleLine">
          <h2>Registered accounts ({users.length})</h2>
          <button type="button" onClick={() => void loadOverview()} disabled={loading || updatingId !== null}>
            {loading ? "Refreshing…" : "Refresh"}
          </button>
        </div>

        {error ? <p className="err">{error}</p> : null}

        {loading && users.length === 0 ? (
          <p className="small">Loading accounts…</p>
        ) : (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Email</th>
                  <th scope="col">Role</th>
                  <th scope="col">Completed</th>
                  <th scope="col">Drafts / Notes</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => {
                  const nextRole: UserRole = u.role === "instructor" ? "student" : "instructor";
                  const isSelf = u.userId === user.id;
                  return (
                    <tr key={u.userId}>
                      <td>{u.fullName}</td>
                      <td>{u.email}</td>
                      <td>
                        <span className={`tag ${u.role === "instructor" ? "lv3" : "lv1"}`}>
                          {u.role}
                        </span>
                      </td>
                      <td>{u.completedCount} / 36</td>
                      <td>{u.draftCount}</td>
                      <td>
                        <button
                          type="button"
                          disabled={isSelf || updatingId !== null || loading}
                          onClick={() => void handleRoleChange(u.userId, nextRole)}
                        >
                          {isSelf
                            ? "Current user"
                            : updatingId === u.userId
                              ? "Saving…"
                              : `Set ${nextRole}`}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
