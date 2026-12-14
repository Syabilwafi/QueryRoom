import "varlock/auto-load";
import fs from "node:fs";
import path from "node:path";

import { ENV } from "./env";
import { attendance, createDb, event, registration, student, track, venue } from "./index";

interface SeedDataFile {
  track: Array<[number, string]>;
  venue: Array<[number, string, number]>;
  student: Array<[number, string, string, string]>;
  event: Array<[number, string, number, number, string, number, number]>;
  registration: Array<[number, number, number, string, string]>;
  attendance: Array<[number, string]>;
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

async function main() {
  const seedPath =
    process.env.SEED_DATA_PATH ??
    path.resolve(process.cwd(), "../../apps/web/public/data/seed-data.json");

  if (!fs.existsSync(seedPath)) {
    throw new Error(`Seed data file not found at ${seedPath}`);
  }

  const raw = JSON.parse(fs.readFileSync(seedPath, "utf8")) as SeedDataFile;
  const db = createDb(ENV);

  try {
    console.log("Seeding Campus Festival database...");

    await db
      .insert(track)
      .values(raw.track.map(([trackId, trackName]) => ({ trackId, trackName })))
      .onConflictDoNothing();

    await db
      .insert(venue)
      .values(raw.venue.map(([venueId, venueName, seats]) => ({ venueId, venueName, seats })))
      .onConflictDoNothing();

    for (const batch of chunk(raw.student, 250)) {
      await db
        .insert(student)
        .values(
          batch.map(([studentId, fullName, email, program]) => ({
            studentId,
            fullName,
            email,
            program,
          })),
        )
        .onConflictDoNothing();
    }

    for (const batch of chunk(raw.event, 100)) {
      await db
        .insert(event)
        .values(
          batch.map(([eventId, title, trackId, venueId, startsAt, capacity, feeIdr]) => ({
            eventId,
            title,
            trackId,
            venueId,
            startsAt,
            capacity,
            feeIdr,
          })),
        )
        .onConflictDoNothing();
    }

    for (const batch of chunk(raw.registration, 250)) {
      await db
        .insert(registration)
        .values(
          batch.map(([registrationId, eventId, studentId, bookedAt, status]) => ({
            registrationId,
            eventId,
            studentId,
            bookedAt,
            status,
          })),
        )
        .onConflictDoNothing();
    }

    for (const batch of chunk(raw.attendance, 250)) {
      await db
        .insert(attendance)
        .values(batch.map(([registrationId, checkedAt]) => ({ registrationId, checkedAt })))
        .onConflictDoNothing();
    }

    console.log("Seed complete:", {
      track: raw.track.length,
      venue: raw.venue.length,
      student: raw.student.length,
      event: raw.event.length,
      registration: raw.registration.length,
      attendance: raw.attendance.length,
    });
  } finally {
    await db.$pool.end();
  }
}

main().catch((err) => {
  console.error("Failed to seed database:", err);
  process.exit(1);
});
