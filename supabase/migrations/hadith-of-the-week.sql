-- Study With Rameen · Hadith of the Week (2026-12-02)
--
-- One hadith a week for Islamiyat students, 20 in total. The hadiths
-- themselves (text, teachings, actions, card titles, recall gaps) live in
-- data/hadiths.json; only the schedule and each student's progress live here.
--
--   hadith_schedule   one row per cohort: the Monday Hadith 1 opened. The
--                     current week's hadith is worked out from it (week 1 =
--                     Hadith 1, week 2 = Hadith 2 ...), so it changes by
--                     itself every Monday. The teacher can move it a week
--                     back or forward from her Hadith of the Week page.
--   hadith_progress   one row per student per hadith once they've learned it
--                     (finished all the steps), plus how many extra looks
--                     they needed and how often they practised it again.
--
-- Students read their own cohort's schedule and only their own progress;
-- they can add/update only their own progress rows. The teacher sets the
-- schedule and reads everyone's progress. Safe to re-run.

create table if not exists public.hadith_schedule (
  cohort_id text primary key,
  start_date date not null check (extract(isodow from start_date) = 1),
  updated_at timestamptz not null default now()
);

create table if not exists public.hadith_progress (
  student_id uuid not null references public.students(id) on delete cascade,
  hadith_num integer not null check (hadith_num between 1 and 20),
  learned_at timestamptz not null default now(),
  extra_looks integer not null default 0 check (extra_looks >= 0),
  practice_count integer not null default 0 check (practice_count >= 0),
  last_practised_at timestamptz,
  primary key (student_id, hadith_num)
);

alter table public.hadith_schedule enable row level security;
alter table public.hadith_progress enable row level security;

drop policy if exists "Students can read their cohort's hadith schedule" on public.hadith_schedule;
create policy "Students can read their cohort's hadith schedule"
  on public.hadith_schedule for select
  using (cohort_id = (select s.cohort_id from public.students s where s.id = auth.uid()));

drop policy if exists "Teacher can manage hadith schedule" on public.hadith_schedule;
create policy "Teacher can manage hadith schedule"
  on public.hadith_schedule for all
  using (auth.uid() = 'e6e72a6c-2242-42f4-8a09-116af571bb95'::uuid)
  with check (auth.uid() = 'e6e72a6c-2242-42f4-8a09-116af571bb95'::uuid);

drop policy if exists "Students can view their own hadith progress" on public.hadith_progress;
create policy "Students can view their own hadith progress"
  on public.hadith_progress for select using (student_id = auth.uid());

drop policy if exists "Students can add their own hadith progress" on public.hadith_progress;
create policy "Students can add their own hadith progress"
  on public.hadith_progress for insert with check (student_id = auth.uid());

drop policy if exists "Students can update their own hadith progress" on public.hadith_progress;
create policy "Students can update their own hadith progress"
  on public.hadith_progress for update
  using (student_id = auth.uid())
  with check (student_id = auth.uid());

drop policy if exists "Teacher can view hadith progress" on public.hadith_progress;
create policy "Teacher can view hadith progress"
  on public.hadith_progress for select
  using (auth.uid() = 'e6e72a6c-2242-42f4-8a09-116af571bb95'::uuid);

revoke all on table public.hadith_schedule, public.hadith_progress from anon, authenticated;
grant select, insert, update, delete on table public.hadith_schedule to authenticated;
grant select, insert, update on table public.hadith_progress to authenticated;
grant all on table public.hadith_schedule, public.hadith_progress to service_role;

notify pgrst, 'reload schema';
