import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";

export const track = pgTable("track", {
  trackId: integer("track_id").primaryKey(),
  trackName: text("track_name").notNull().unique("track_track_name_key"),
});

export const venue = pgTable(
  "venue",
  {
    venueId: integer("venue_id").primaryKey(),
    venueName: text("venue_name").notNull().unique("venue_venue_name_key"),
    seats: integer("seats").notNull(),
  },
  (table) => [check("venue_seats_check", sql`${table.seats} > 0`)],
);

export const student = pgTable("student", {
  studentId: integer("student_id").primaryKey(),
  fullName: text("full_name").notNull(),
  email: text("email").notNull().unique("student_email_key"),
  program: text("program").notNull(),
});

export const event = pgTable(
  "event",
  {
    eventId: integer("event_id").primaryKey(),
    title: text("title").notNull(),
    trackId: integer("track_id")
      .notNull()
      .references(() => track.trackId),
    venueId: integer("venue_id")
      .notNull()
      .references(() => venue.venueId),
    startsAt: timestamp("starts_at", { mode: "string" }).notNull(),
    capacity: integer("capacity").notNull(),
    feeIdr: integer("fee_idr").notNull(),
  },
  (table) => [
    check("event_capacity_check", sql`${table.capacity} > 0`),
    check("event_fee_idr_check", sql`${table.feeIdr} >= 0`),
  ],
);

export const registration = pgTable(
  "registration",
  {
    registrationId: integer("registration_id").primaryKey(),
    eventId: integer("event_id")
      .notNull()
      .references(() => event.eventId),
    studentId: integer("student_id")
      .notNull()
      .references(() => student.studentId),
    bookedAt: timestamp("booked_at", { mode: "string" }).notNull(),
    status: text("status").notNull(),
  },
  (table) => [
    unique("registration_event_id_student_id_key").on(table.eventId, table.studentId),
    check(
      "registration_status_check",
      sql`${table.status} = ANY (ARRAY['confirmed'::text, 'waitlisted'::text, 'cancelled'::text])`,
    ),
  ],
);

export const attendance = pgTable("attendance", {
  registrationId: integer("registration_id")
    .primaryKey()
    .references(() => registration.registrationId),
  checkedAt: timestamp("checked_at", { mode: "string" }).notNull(),
});

export const labProgress = pgTable.withRLS(
  "lab_progress",
  {
    workspaceId: text("workspace_id").notNull(),
    problemId: integer("problem_id").notNull(),
    completed: boolean("completed").notNull().default(false),
    draftSql: text("draft_sql").notNull().default(""),
    notes: text("notes").notNull().default(""),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.workspaceId, table.problemId] })],
);

export const appUsers = pgTable.withRLS(
  "app_users",
  {
    userId: text("user_id").primaryKey(),
    email: text("email").notNull().unique("app_users_email_key"),
    fullName: text("full_name").notNull(),
    passwordHash: text("password_hash").notNull(),
    role: text("role").notNull().default("student"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      "app_users_role_check",
      sql`${table.role} = ANY (ARRAY['student'::text, 'instructor'::text])`,
    ),
  ],
);
