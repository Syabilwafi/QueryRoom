"use client";

import Link from "next/link";
import { useEffect } from "react";

import { useLab } from "@/components/lab-provider";
import {
  bank,
  DIFFICULTY_LEVELS,
  formatProblemNumber,
  TOPIC_ICONS,
  topics,
} from "@/lib/lab-data";

const PAGE_SIZE = 8;

export default function PracticePage() {
  const { done, filters, setFilters } = useLab();
  const { topic, level, status, search, page } = filters;

  useEffect(() => {
    document.title = "Campus Festival Lab · Queryroom";
  }, []);

  const completedCount = bank.filter((q) => done[q.id]).length;
  const searchTerm = search.trim().toLowerCase();

  const matching = bank.filter(
    (q) =>
      (topic === -1 || q.t === topic) &&
      (level === "0" || q.level === Number(level)) &&
      (status === "all" || Boolean(done[q.id]) === (status === "done")) &&
      [q.title, q.prompt, topics[q.t], `Q${formatProblemNumber(q.id)}`]
        .join(" ")
        .toLowerCase()
        .includes(searchTerm),
  );

  const pages = Math.max(1, Math.ceil(matching.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages);
  const slice = matching.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  return (
    <>
      <div className="hero">
        <div className="heroText">
          <div className="eyebrow">PostgreSQL practice workspace</div>
          <h1>Campus Festival Lab</h1>
          <p>
            Work through a student-run festival’s bookings, waitlists and check-ins with a real
            database at your desk.
          </p>
          <div className="heroStats">
            <span>
              <b>36</b> problems
            </span>
            <span>
              <b>6</b> topics
            </span>
            <span>
              <b>6</b> tables
            </span>
          </div>
        </div>
        <div className="art" aria-hidden="true">
          <div className="artTitle">public / campus_festival</div>
          <div className="artBoard">
            <span className="artNode n1">event</span>
            <div className="cylinder">
              <span className="ring" />
            </div>
            <span className="artNode n2">registration</span>
          </div>
        </div>
      </div>

      <div className="sectionHead">
        <h2>Problem bank</h2>
        <div className="meter">
          {completedCount} of {bank.length} completed
          <progress value={completedCount} max={bank.length} aria-label="Exam progress" />
        </div>
      </div>

      <div className="layout">
        <aside className="panel topics" aria-label="Topics">
          <div className="subhead">Browse topics</div>
          {[-1, ...topics.keys()].map((t) => {
            const selected = topic === t;
            return (
              <button
                key={t}
                type="button"
                className={`topic ${selected ? "selected" : ""}`}
                aria-pressed={selected}
                onClick={() => setFilters((prev) => ({ ...prev, topic: t, page: 1 }))}
              >
                {t < 0 ? (
                  <span className="icon" aria-hidden="true">
                    ⊞
                  </span>
                ) : (
                  <span className={`icon ic${t}`} aria-hidden="true">
                    {TOPIC_ICONS[t]}
                  </span>
                )}
                {topics[t] || "All problems"}
                <em>{t < 0 ? bank.length : 6}</em>
              </button>
            );
          })}
        </aside>

        <section>
          <div className="toolbar">
            <label className="search">
              <span className="sr">Search problems</span>
              <input
                type="search"
                placeholder="Search problems…"
                value={search}
                onChange={(e) =>
                  setFilters((prev) => ({ ...prev, search: e.target.value, page: 1 }))
                }
              />
            </label>

            <select
              aria-label="Difficulty"
              value={level}
              onChange={(e) => setFilters((prev) => ({ ...prev, level: e.target.value, page: 1 }))}
            >
              <option value="0">All difficulties</option>
              {DIFFICULTY_LEVELS.slice(1).map((label, idx) => (
                <option key={label} value={String(idx + 1)}>
                  {label}
                </option>
              ))}
            </select>

            <select
              aria-label="Completion"
              value={status}
              onChange={(e) => setFilters((prev) => ({ ...prev, status: e.target.value, page: 1 }))}
            >
              <option value="all">All progress</option>
              <option value="open">Unsolved</option>
              <option value="done">Completed</option>
            </select>
          </div>

          <div className="listMeta" role="status">
            {matching.length} matching problem{matching.length === 1 ? "" : "s"}
          </div>

          <div className="panel list">
            {slice.length > 0 ? (
              slice.map((q) => (
                <Link key={q.id} href={`/practice/${q.id}`} className="qrow">
                  <span className="qnum">{formatProblemNumber(q.id)}</span>
                  <span className={`icon ic${q.t}`} aria-hidden="true">
                    {TOPIC_ICONS[q.t]}
                  </span>
                  <div>
                    <strong>{q.title}</strong>
                    <small>
                      {topics[q.t]} · {q.mode}
                    </small>
                  </div>
                  <span className={`tag lv${q.level}`}>{DIFFICULTY_LEVELS[q.level]}</span>
                  {done[q.id] ? (
                    <span className="tick" aria-label="Completed">
                      ✓
                    </span>
                  ) : null}
                </Link>
              ))
            ) : (
              <div className="empty">
                No problems match these filters.{" "}
                <button
                  type="button"
                  onClick={() =>
                    setFilters({
                      topic: -1,
                      level: "0",
                      status: "all",
                      search: "",
                      page: 1,
                    })
                  }
                >
                  Clear filters
                </button>
              </div>
            )}
          </div>

          {pages > 1 ? (
            <div className="actions paging">
              <button
                type="button"
                disabled={currentPage === 1}
                onClick={() =>
                  setFilters((prev) => ({ ...prev, page: Math.max(1, currentPage - 1) }))
                }
              >
                Previous
              </button>
              <span className="small">
                Page {currentPage} of {pages}
              </span>
              <button
                type="button"
                disabled={currentPage === pages}
                onClick={() =>
                  setFilters((prev) => ({ ...prev, page: Math.min(pages, currentPage + 1) }))
                }
              >
                Next
              </button>
            </div>
          ) : null}
        </section>
      </div>
    </>
  );
}
