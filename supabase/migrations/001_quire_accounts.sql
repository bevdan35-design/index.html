-- Quire online accounts: saved invoices and reminder history.
-- Run once in Supabase: SQL Editor > New query > paste all of this > Run.

create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  local_id text not null check (char_length(local_id) between 1 and 64),
  number text not null default '' check (char_length(number) <= 64),
  client_name text not null default '' check (char_length(client_name) <= 200),
  client_email text check (client_email is null or (char_length(client_email) <= 254 and client_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$')),
  currency text not null default 'USD' check (char_length(currency) <= 8),
  total_minor bigint not null default 0,
  total_text text not null default '' check (char_length(total_text) <= 64),
  due_date date,
  status text not null default 'draft' check (status in ('draft', 'sent', 'paid')),
  pay_link text check (pay_link is null or (char_length(pay_link) <= 500 and pay_link ~ '^https://')),
  reminders_on boolean not null default true,
  reminders_sent integer not null default 0,
  last_reminder_at timestamptz,
  paid_at timestamptz,
  data jsonb not null check (octet_length(data::text) <= 1000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, local_id)
);

create index if not exists invoices_due_sent on public.invoices (due_date) where status = 'sent';

create or replace function public.quire_touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists invoices_touch on public.invoices;
create trigger invoices_touch before update on public.invoices
  for each row execute function public.quire_touch_updated_at();

-- Each signed-in person can see and change only their own invoices.
alter table public.invoices enable row level security;

drop policy if exists "own invoices read" on public.invoices;
drop policy if exists "own invoices insert" on public.invoices;
drop policy if exists "own invoices update" on public.invoices;
drop policy if exists "own invoices delete" on public.invoices;
create policy "own invoices read" on public.invoices for select to authenticated using ((select auth.uid()) = user_id);
create policy "own invoices insert" on public.invoices for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own invoices update" on public.invoices for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own invoices delete" on public.invoices for delete to authenticated using ((select auth.uid()) = user_id);

-- People can edit their invoices, but not the reminder counters,
-- so nobody can reset them to send extra emails.
revoke all on public.invoices from anon, authenticated;
grant select, delete on public.invoices to authenticated;
grant insert (user_id, local_id, number, client_name, client_email, currency, total_minor, total_text, due_date, status, pay_link, reminders_on, paid_at, data)
  on public.invoices to authenticated;
grant update (user_id, local_id, number, client_name, client_email, currency, total_minor, total_text, due_date, status, pay_link, reminders_on, paid_at, data)
  on public.invoices to authenticated;

-- One line per reminder email. Only the reminder job can read or write it.
create table if not exists public.reminder_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  invoice_id uuid references public.invoices (id) on delete set null,
  sent_to text not null,
  sent_at timestamptz not null default now()
);
create index if not exists reminder_log_sent_at on public.reminder_log (sent_at);
alter table public.reminder_log enable row level security;
revoke all on public.reminder_log from anon, authenticated;
