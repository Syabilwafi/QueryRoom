-- Campus Festival Database Lab + Workspace Progress Schema
-- Compatible with PostgreSQL 17+ and Supabase

CREATE TABLE IF NOT EXISTS public.track (
    track_id integer NOT NULL,
    track_name text NOT NULL,
    CONSTRAINT track_pkey PRIMARY KEY (track_id),
    CONSTRAINT track_track_name_key UNIQUE (track_name)
);

COMMENT ON TABLE public.track IS 'Festival subject areas.';
COMMENT ON COLUMN public.track.track_id IS 'Track identifier';
COMMENT ON COLUMN public.track.track_name IS 'Subject area';

CREATE TABLE IF NOT EXISTS public.venue (
    venue_id integer NOT NULL,
    venue_name text NOT NULL,
    seats integer NOT NULL,
    CONSTRAINT venue_pkey PRIMARY KEY (venue_id),
    CONSTRAINT venue_venue_name_key UNIQUE (venue_name),
    CONSTRAINT venue_seats_check CHECK ((seats > 0))
);

COMMENT ON TABLE public.venue IS 'Rooms available during the festival.';
COMMENT ON COLUMN public.venue.venue_id IS 'Room identifier';
COMMENT ON COLUMN public.venue.venue_name IS 'Room name';
COMMENT ON COLUMN public.venue.seats IS 'Physical seat count';

CREATE TABLE IF NOT EXISTS public.student (
    student_id integer NOT NULL,
    full_name text NOT NULL,
    email text NOT NULL,
    program text NOT NULL,
    CONSTRAINT student_pkey PRIMARY KEY (student_id),
    CONSTRAINT student_email_key UNIQUE (email)
);

COMMENT ON TABLE public.student IS 'Synthetic participants, including students who never registered.';
COMMENT ON COLUMN public.student.student_id IS 'Student identifier';
COMMENT ON COLUMN public.student.full_name IS 'Display name, may repeat';
COMMENT ON COLUMN public.student.email IS 'Fictional contact address';
COMMENT ON COLUMN public.student.program IS 'Degree program';

CREATE TABLE IF NOT EXISTS public.event (
    event_id integer NOT NULL,
    title text NOT NULL,
    track_id integer NOT NULL REFERENCES public.track(track_id),
    venue_id integer NOT NULL REFERENCES public.venue(venue_id),
    starts_at timestamp without time zone NOT NULL,
    capacity integer NOT NULL,
    fee_idr integer NOT NULL,
    CONSTRAINT event_pkey PRIMARY KEY (event_id),
    CONSTRAINT event_capacity_check CHECK ((capacity > 0)),
    CONSTRAINT event_fee_idr_check CHECK ((fee_idr >= 0))
);

COMMENT ON TABLE public.event IS 'One scheduled session per row. All timestamps use Jakarta local time.';
COMMENT ON COLUMN public.event.event_id IS 'Session identifier';
COMMENT ON COLUMN public.event.title IS 'Session title';
COMMENT ON COLUMN public.event.track_id IS 'Subject area';
COMMENT ON COLUMN public.event.venue_id IS 'Assigned room';
COMMENT ON COLUMN public.event.starts_at IS 'Local session start';
COMMENT ON COLUMN public.event.capacity IS 'Maximum confirmed registrations';
COMMENT ON COLUMN public.event.fee_idr IS 'Listed fee in rupiah, zero means free';

CREATE TABLE IF NOT EXISTS public.registration (
    registration_id integer NOT NULL,
    event_id integer NOT NULL REFERENCES public.event(event_id),
    student_id integer NOT NULL REFERENCES public.student(student_id),
    booked_at timestamp without time zone NOT NULL,
    status text NOT NULL,
    CONSTRAINT registration_pkey PRIMARY KEY (registration_id),
    CONSTRAINT registration_event_id_student_id_key UNIQUE (event_id, student_id),
    CONSTRAINT registration_status_check CHECK ((status = ANY (ARRAY['confirmed'::text, 'waitlisted'::text, 'cancelled'::text])))
);

COMMENT ON TABLE public.registration IS 'One registration per student and event. Cancelled rows stay in the history.';
COMMENT ON COLUMN public.registration.registration_id IS 'Registration identifier';
COMMENT ON COLUMN public.registration.event_id IS 'Booked session';
COMMENT ON COLUMN public.registration.student_id IS 'Registrant';
COMMENT ON COLUMN public.registration.booked_at IS 'Original booking time, Jakarta';
COMMENT ON COLUMN public.registration.status IS 'Current registration state';

CREATE TABLE IF NOT EXISTS public.attendance (
    registration_id integer NOT NULL REFERENCES public.registration(registration_id),
    checked_at timestamp without time zone NOT NULL,
    CONSTRAINT attendance_pkey PRIMARY KEY (registration_id)
);

COMMENT ON TABLE public.attendance IS 'One verified check-in per attending registration. An absent row means no check-in.';
COMMENT ON COLUMN public.attendance.registration_id IS 'Registration checked in';
COMMENT ON COLUMN public.attendance.checked_at IS 'Local check-in time';

CREATE TABLE IF NOT EXISTS public.lab_progress (
    workspace_id text NOT NULL,
    problem_id integer NOT NULL,
    completed boolean NOT NULL DEFAULT false,
    draft_sql text NOT NULL DEFAULT '',
    notes text NOT NULL DEFAULT '',
    updated_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT lab_progress_pkey PRIMARY KEY (workspace_id, problem_id)
);

COMMENT ON TABLE public.lab_progress IS 'Persisted user progress, SQL drafts, and notes per browser workspace.';

CREATE TABLE IF NOT EXISTS public.app_users (
    user_id text NOT NULL,
    email text NOT NULL,
    full_name text NOT NULL,
    password_hash text NOT NULL,
    role text NOT NULL DEFAULT 'student',
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT app_users_pkey PRIMARY KEY (user_id),
    CONSTRAINT app_users_email_key UNIQUE (email),
    CONSTRAINT app_users_role_check CHECK ((role = ANY (ARRAY['student'::text, 'instructor'::text])))
);

COMMENT ON TABLE public.app_users IS 'Registered Queryroom accounts and RBAC roles (student or instructor).';
