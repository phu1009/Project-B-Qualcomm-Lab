SET client_encoding='UTF8';
SET standard_conforming_strings=on;
CREATE TABLE public.attendance (
    id integer NOT NULL,
    user_id character varying(255) NOT NULL,
    timetable_id integer NOT NULL,
    checked_in_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE SEQUENCE public.attendance_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.attendance_id_seq OWNED BY public.attendance.id;

CREATE TABLE public.course_item (
    course_id integer,
    item_id integer
);

CREATE TABLE public.courses (
    id integer NOT NULL,
    name character varying(50) NOT NULL
);

CREATE SEQUENCE public.courses_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.courses_id_seq OWNED BY public.courses.id;

CREATE TABLE public.feedback (
    id integer NOT NULL,
    user_id character varying(255) NOT NULL,
    content text NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL
);

CREATE SEQUENCE public.feedback_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.feedback_id_seq OWNED BY public.feedback.id;

CREATE TABLE public.item_units (
    id integer NOT NULL,
    item_id integer,
    lab_id integer,
    status character varying(20) DEFAULT 'Available'::character varying NOT NULL
);

CREATE SEQUENCE public.item_units_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.item_units_id_seq OWNED BY public.item_units.id;

CREATE TABLE public.items (
    id integer NOT NULL,
    name character varying(50) NOT NULL
);

CREATE SEQUENCE public.items_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.items_id_seq OWNED BY public.items.id;

CREATE TABLE public.labs (
    id integer NOT NULL,
    name character varying(100)
);

CREATE SEQUENCE public.labs_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.labs_id_seq OWNED BY public.labs.id;

CREATE TABLE public.reservations (
    id integer NOT NULL,
    item_unit_id integer,
    user_id character varying(255),
    borrow_date timestamp without time zone DEFAULT now() NOT NULL,
    actual_return_date timestamp without time zone,
    timetable_id integer,
    is_approved boolean,
    approved boolean
);

CREATE SEQUENCE public.reservations_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.reservations_id_seq OWNED BY public.reservations.id;

CREATE TABLE public.roles (
    id integer NOT NULL,
    name character varying(100)
);

CREATE SEQUENCE public.roles_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.roles_id_seq OWNED BY public.roles.id;

CREATE TABLE public.timetable (
    id integer NOT NULL,
    course_id integer,
    day_of_week integer NOT NULL,
    start_time time without time zone NOT NULL,
    end_time time without time zone NOT NULL,
    CONSTRAINT timetable_day_of_week_check CHECK (((day_of_week >= 0) AND (day_of_week <= 6)))
);

CREATE SEQUENCE public.timetable_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.timetable_id_seq OWNED BY public.timetable.id;

CREATE TABLE public.timetable_user (
    timetable_id integer NOT NULL,
    user_id character varying(255) NOT NULL
);

CREATE TABLE public.users (
    id character varying(255) NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    password_hash character varying(255) NOT NULL,
    role_id integer
);

CREATE SEQUENCE public.users_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.users_id_seq OWNED BY public.users.id;

CREATE VIEW public.v_reservations AS
 SELECT r.id,
    r.borrow_date,
    r.actual_return_date,
    r.approved,
    i.name AS item_name,
    iu.id AS item_unit_id,
    u.id AS user_id,
    c.name AS course_name,
    l.name AS lab_name,
    t.day_of_week,
    t.start_time,
    t.end_time
   FROM ((((((public.reservations r
     JOIN public.item_units iu ON ((iu.id = r.item_unit_id)))
     JOIN public.items i ON ((i.id = iu.item_id)))
     JOIN public.users u ON (((u.id)::text = (r.user_id)::text)))
     JOIN public.timetable t ON ((t.id = r.timetable_id)))
     JOIN public.courses c ON ((c.id = t.course_id)))
     JOIN public.labs l ON ((l.id = iu.lab_id)));

ALTER TABLE ONLY public.attendance ALTER COLUMN id SET DEFAULT nextval('public.attendance_id_seq'::regclass);

ALTER TABLE ONLY public.courses ALTER COLUMN id SET DEFAULT nextval('public.courses_id_seq'::regclass);

ALTER TABLE ONLY public.feedback ALTER COLUMN id SET DEFAULT nextval('public.feedback_id_seq'::regclass);

ALTER TABLE ONLY public.item_units ALTER COLUMN id SET DEFAULT nextval('public.item_units_id_seq'::regclass);

ALTER TABLE ONLY public.items ALTER COLUMN id SET DEFAULT nextval('public.items_id_seq'::regclass);

ALTER TABLE ONLY public.labs ALTER COLUMN id SET DEFAULT nextval('public.labs_id_seq'::regclass);

ALTER TABLE ONLY public.reservations ALTER COLUMN id SET DEFAULT nextval('public.reservations_id_seq'::regclass);

ALTER TABLE ONLY public.roles ALTER COLUMN id SET DEFAULT nextval('public.roles_id_seq'::regclass);

ALTER TABLE ONLY public.timetable ALTER COLUMN id SET DEFAULT nextval('public.timetable_id_seq'::regclass);

ALTER TABLE ONLY public.users ALTER COLUMN id SET DEFAULT nextval('public.users_id_seq'::regclass);

COPY public.attendance (id, user_id, timetable_id, checked_in_at) FROM stdin;
1	user1	9	2026-04-09 21:02:33.833424+07
\.
COPY public.course_item (course_id, item_id) FROM stdin;
1	1
1	2
2	1
2	2
\.
COPY public.courses (id, name) FROM stdin;
1	cos1
2	cos2
\.
COPY public.item_units (id, item_id, lab_id, status) FROM stdin;
1	1	1	Available
2	1	1	Available
3	1	1	Available
4	1	1	Available
5	2	2	Available
6	2	2	Available
7	2	2	Available
8	2	2	Available
\.
COPY public.items (id, name) FROM stdin;
1	device_1
2	device_2
3	device_3
\.
COPY public.labs (id, name) FROM stdin;
1	Lab 1
2	Lab 2
\.
COPY public.reservations (id, item_unit_id, user_id, borrow_date, actual_return_date, timetable_id, is_approved, approved) FROM stdin;
1	1	user1	2026-04-08 16:04:48.944876	2026-04-08 16:20:05.187751	8	\N	f
\.
COPY public.roles (id, name) FROM stdin;
1	student
2	admin
\.
COPY public.timetable (id, course_id, day_of_week, start_time, end_time) FROM stdin;
1	1	1	09:00:00	10:30:00
2	1	3	14:00:00	15:30:00
3	2	2	08:00:00	09:30:00
4	2	4	13:00:00	14:30:00
5	1	0	00:00:00	23:59:00
6	1	1	00:00:00	23:59:00
7	1	2	00:00:00	23:59:00
8	1	3	00:00:00	23:59:00
9	1	4	00:00:00	23:59:00
10	1	5	00:00:00	23:59:00
11	1	6	00:00:00	23:59:00
12	1	1	08:18:00	10:20:00
\.
COPY public.timetable_user (timetable_id, user_id) FROM stdin;
5	user1
6	user1
7	user1
8	user1
9	user1
10	user1
11	user1
\.
COPY public.users (id, created_at, password_hash, role_id) FROM stdin;
user1	2026-04-08 08:41:47.659174	$2b$10$dBJOl3fvxt7Di9tNQqC/4e3tMQ/s0wbXPPvdVIHbkMher2v70a.dC	1
user2	2026-04-09 19:45:52.846968	$2b$10$ZM7oieN5a7O8jOhoDXm0Z.nkgPbBWHQgvkDE7RsB4r8yB5XUEChZW	1
admin	2026-04-10 00:09:39.360783	$2a$10$yq36HjFxCwW130KtXRKE7.g8QHuEEQvtF6UrwSue4fDdEhcA4YtHe	2
\.
SELECT pg_catalog.setval('public.attendance_id_seq', 1, true);

SELECT pg_catalog.setval('public.courses_id_seq', 2, true);

SELECT pg_catalog.setval('public.feedback_id_seq', 1, false);

SELECT pg_catalog.setval('public.item_units_id_seq', 8, true);

SELECT pg_catalog.setval('public.items_id_seq', 3, true);

SELECT pg_catalog.setval('public.labs_id_seq', 2, true);

SELECT pg_catalog.setval('public.reservations_id_seq', 2, true);

SELECT pg_catalog.setval('public.roles_id_seq', 2, true);

SELECT pg_catalog.setval('public.timetable_id_seq', 12, true);

SELECT pg_catalog.setval('public.users_id_seq', 1, false);

ALTER TABLE ONLY public.attendance
    ADD CONSTRAINT attendance_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.courses
    ADD CONSTRAINT courses_name_key UNIQUE (name);

ALTER TABLE ONLY public.courses
    ADD CONSTRAINT courses_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.feedback
    ADD CONSTRAINT feedback_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.item_units
    ADD CONSTRAINT item_units_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.items
    ADD CONSTRAINT items_name_key UNIQUE (name);

ALTER TABLE ONLY public.items
    ADD CONSTRAINT items_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.labs
    ADD CONSTRAINT labs_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.reservations
    ADD CONSTRAINT reservations_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.roles
    ADD CONSTRAINT roles_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.timetable
    ADD CONSTRAINT timetable_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.timetable_user
    ADD CONSTRAINT timetable_user_pkey PRIMARY KEY (timetable_id, user_id);

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);

CREATE INDEX idx_item_units_item_id ON public.item_units USING btree (item_id);

CREATE INDEX idx_reservations_item_unit_id ON public.reservations USING btree (item_unit_id);

CREATE INDEX idx_reservations_timetable_id ON public.reservations USING btree (timetable_id);

CREATE INDEX idx_reservations_user_id ON public.reservations USING btree (user_id);

CREATE INDEX idx_timetable_user_user_id ON public.timetable_user USING btree (user_id);

CREATE UNIQUE INDEX uq_one_active_borrow ON public.reservations USING btree (item_unit_id) WHERE (actual_return_date IS NULL);

ALTER TABLE ONLY public.attendance
    ADD CONSTRAINT attendance_timetable_id_fkey FOREIGN KEY (timetable_id) REFERENCES public.timetable(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.attendance
    ADD CONSTRAINT attendance_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.course_item
    ADD CONSTRAINT course_item_course_id_fkey FOREIGN KEY (course_id) REFERENCES public.courses(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.course_item
    ADD CONSTRAINT course_item_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.items(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.feedback
    ADD CONSTRAINT feedback_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.item_units
    ADD CONSTRAINT item_units_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.items(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.item_units
    ADD CONSTRAINT item_units_lab_id_fkey FOREIGN KEY (lab_id) REFERENCES public.labs(id);

ALTER TABLE ONLY public.reservations
    ADD CONSTRAINT reservations_timetable_id_fkey FOREIGN KEY (timetable_id) REFERENCES public.timetable(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.reservations
    ADD CONSTRAINT reservations_unit_item_id_fkey FOREIGN KEY (item_unit_id) REFERENCES public.item_units(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.reservations
    ADD CONSTRAINT reservations_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.timetable
    ADD CONSTRAINT timetable_course_id_fkey FOREIGN KEY (course_id) REFERENCES public.courses(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.timetable_user
    ADD CONSTRAINT timetable_user_timetable_id_fkey FOREIGN KEY (timetable_id) REFERENCES public.timetable(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_role_id_fkey FOREIGN KEY (role_id) REFERENCES public.roles(id);

