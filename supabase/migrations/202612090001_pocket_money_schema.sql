-- Pocket Money: schema and row-level security.
-- The existing smart-money project already contains the core tables.
alter table public.profiles drop constraint if exists profiles_preferred_language_check;
alter table public.profiles add constraint profiles_preferred_language_check
  check (preferred_language = any (array['fr'::text, 'en'::text, 'ar'::text]));
alter table public.savings_goals add column if not exists current_amount numeric not null default 0;
alter table public.savings_goals drop constraint if exists savings_goals_current_amount_check;
alter table public.savings_goals add constraint savings_goals_current_amount_check
  check (current_amount >= 0 and current_amount <= target_amount);
-- Every table must keep RLS enabled; policies are scoped to auth.uid().
alter table public.transactions enable row level security;
alter table public.budget_plans enable row level security;
alter table public.savings_goals enable row level security;
alter table public.profiles enable row level security;