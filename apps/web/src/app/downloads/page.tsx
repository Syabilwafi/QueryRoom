"use client";

import { useEffect } from "react";

export default function DownloadsPage() {
  useEffect(() => {
    document.title = "Downloads · Queryroom";
  }, []);

  return (
    <>
      <div className="pageIntro">
        <div className="eyebrow">Study materials</div>
        <h1>Downloads</h1>
        <p>Use the same seeded dataset and problem bank on your own PostgreSQL installation.</p>
      </div>

      <div className="resources">
        <article className="panel box">
          <span className="icon" aria-hidden="true">
            ▤
          </span>
          <h2>PostgreSQL dump</h2>
          <p>
            Six populated tables with named columns, constraints and column comments. Generated with
            seed 19019.
          </p>
          <a className="primary" href="/downloads/campus-festival.txt" download="campus-festival.txt">
            Download database (.txt)
          </a>
        </article>

        <article className="panel box">
          <span className="icon ic3" aria-hidden="true">
            ≡
          </span>
          <h2>Problem bank</h2>
          <p>
            All 36 exercises, grouped by topic and difficulty, with the givens and output
            requirements for each.
          </p>
          <a className="primary" href="/downloads/exam-problems.txt" download="exam-problems.txt">
            Download problems (.txt)
          </a>
        </article>
      </div>

      <div className="panel box" style={{ marginTop: "18px" }}>
        <h3>Restore in PostgreSQL 17 or later</h3>
        <p>From the download folder, create a fresh database and load the plain-text dump with psql.</p>
        <pre>{`createdb campus_exam
psql -X -v ON_ERROR_STOP=1 --single-transaction -d campus_exam -f campus-festival.txt
psql -d campus_exam -c "SELECT count(*) FROM registration;"`}</pre>
        <p className="small">
          The final query should return 4,862. Every exercise assumes the original dataset unless
          the prompt says otherwise.
        </p>
      </div>
    </>
  );
}
