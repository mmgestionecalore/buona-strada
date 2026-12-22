-- Il taxi di Papà: struttura del database
create table public.profili(
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique, nome text not null default '',
  ruolo text not null check (ruolo in ('papa','figlio')), creato_il timestamptz not null default now());
create table public.codici(
  hash text primary key, ruolo text not null check (ruolo in ('papa','figlio')), nome text not null default '',
  reset_user uuid references auth.users(id) on delete cascade, scade_il timestamptz not null, usato_il timestamptz);
create table public.messaggi(
  id uuid primary key default gen_random_uuid(), testo text not null check (length(testo) between 1 and 1000),
  giorno date, creato_da uuid not null default auth.uid() references auth.users(id) on delete cascade,
  creato_il timestamptz not null default now(), cuore_il timestamptz);

create or replace function public.tocca() returns trigger language plpgsql set search_path='' as
$$ begin new.updated_at = clock_timestamp(); return new; end $$;

do $do$
declare r record;
begin
 for r in select * from (values
  ('corse','quando timestamptz not null, importo numeric(9,2) not null check (importo>=0), metodo text not null check (metodo in (''contanti'',''carta'',''buono'')), nota text, giornata date'),
  ('rifornimenti','quando timestamptz not null, importo numeric(9,2) not null check (importo>=0), litri numeric(8,2), km integer, pieno boolean not null default true, nota text'),
  ('km_giorni','giorno date not null, mattina integer, sera integer, nota text'),
  ('note','giorno date not null, ora text, testo text not null, fatto boolean not null default false'),
  ('luoghi','nome text not null, tipo text not null, lat double precision not null, lng double precision not null, indirizzo text, nota text'),
  ('interventi','giorno date not null, tipo text not null, descrizione text, km integer, officina text, costo numeric(9,2)'),
  ('scadenze','nome text not null, giorno date, ogni_mesi integer, nota text'),
  ('radiotaxi','titolo text not null, telefono text, testo text'),
  ('code','quando timestamptz not null, luogo text not null, livello text not null check (livello in (''vuoto'',''normale'',''fila''))'),
  ('impostazioni','valori jsonb not null default ''{}''::jsonb')
 ) v(t,c) loop
  execute format('create table public.%I (user_id uuid not null default auth.uid() references auth.users(id) on delete cascade, id text not null check (length(id)<=60), %s, eliminato boolean not null default false, updated_at timestamptz not null default now(), primary key(user_id,id))', r.t, r.c);
  execute format('create index on public.%I (user_id, updated_at)', r.t);
  execute format('alter table public.%I enable row level security', r.t);
  execute format('create trigger tocca before insert or update on public.%I for each row execute function public.tocca()', r.t);
  execute format('create policy solo_miei on public.%I for all to authenticated using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()))', r.t);
  execute format('revoke all on public.%I from anon, authenticated', r.t);
  execute format('grant select, insert, update on public.%I to authenticated', r.t);
 end loop;
end $do$;

alter table public.profili enable row level security;
alter table public.codici enable row level security;
alter table public.messaggi enable row level security;
revoke all on public.profili, public.codici, public.messaggi from anon, authenticated;
grant select on public.profili to authenticated;
grant select, insert, delete on public.messaggi to authenticated;
grant all on all tables in schema public to service_role;

create or replace function public.mio_ruolo() returns text language sql stable security definer set search_path='' as
$$ select ruolo from public.profili where user_id=auth.uid() $$;
create policy mio on public.profili for select to authenticated using (user_id=(select auth.uid()));
create policy leggi on public.messaggi for select to authenticated using (
  (select public.mio_ruolo())='figlio' or ((select public.mio_ruolo())='papa' and (giorno is null or giorno <= (now() at time zone 'Europe/Rome')::date)));
create policy scrivi on public.messaggi for insert to authenticated with check ((select public.mio_ruolo())='figlio' and creato_da=(select auth.uid()));
create policy cancella on public.messaggi for delete to authenticated using ((select public.mio_ruolo())='figlio');

create or replace function public.metti_cuore(msg uuid) returns void language sql security definer set search_path='' as
$$ update public.messaggi set cuore_il=coalesce(cuore_il,now()) where id=msg and public.mio_ruolo()='papa' $$;

-- Il figlio puo' creare un codice monouso (24 ore) per far scegliere al papa' una nuova password
create or replace function public.codice_nuova_password() returns text language plpgsql security definer set search_path='' as $$
declare c text; u uuid; n text;
begin
  if public.mio_ruolo() is distinct from 'figlio' then raise exception 'Non consentito'; end if;
  select user_id,nome into u,n from public.profili where ruolo='papa' order by creato_il limit 1;
  if u is null then raise exception 'Papà non ha ancora attivato il suo accesso'; end if;
  c := upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));
  insert into public.codici(hash,ruolo,nome,reset_user,scade_il)
    values(encode(sha256(convert_to(c,'UTF8')),'hex'),'papa',n,u,now()+interval '24 hours');
  return c;
end $$;
revoke all on function public.mio_ruolo(), public.metti_cuore(uuid), public.codice_nuova_password() from public, anon;
grant execute on function public.mio_ruolo(), public.metti_cuore(uuid), public.codice_nuova_password() to authenticated;
