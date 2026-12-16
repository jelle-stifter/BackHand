-- Misbruik beperken (accounts zonder e-mail blijven mogelijk).
-- Uitvoeren NA de vorige bestanden: SQL Editor -> Run. Veilig om opnieuw te draaien.

-- 1. Groottegrens op data-kolommen (tegen volspammen).
alter table public.teams   drop constraint if exists teams_data_size;
alter table public.teams   add  constraint teams_data_size   check (pg_column_size(data) < 50000) not valid;
alter table public.players drop constraint if exists players_data_size;
alter table public.players add  constraint players_data_size check (pg_column_size(data) < 20000) not valid;
alter table public.matches drop constraint if exists matches_data_size;
alter table public.matches add  constraint matches_data_size check (pg_column_size(data) < 50000) not valid;
alter table public.actions drop constraint if exists actions_data_size;
alter table public.actions add  constraint actions_data_size check (pg_column_size(data) < 10000) not valid;

-- 2. Maximum aantal teams per gebruiker (eigen + tegenstanders).
create or replace function public.limit_teams_per_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.created_by is not null
     and (select count(*) from teams where created_by = new.created_by and not deleted) >= 100 then
    raise exception 'te veel teams voor dit account';
  end if;
  return new;
end $$;
drop trigger if exists limit_teams on public.teams;
create trigger limit_teams before insert on public.teams
  for each row execute function public.limit_teams_per_user();

-- 3. Maximum aantal openstaande aanmeldingen per gebruiker (tegen codes raden).
create or replace function public.limit_pending_joins()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'pending'
     and (select count(*) from team_members where user_id = new.user_id and status = 'pending') >= 5 then
    raise exception 'te veel openstaande aanmeldingen';
  end if;
  return new;
end $$;
drop trigger if exists limit_pending on public.team_members;
create trigger limit_pending before insert on public.team_members
  for each row execute function public.limit_pending_joins();
