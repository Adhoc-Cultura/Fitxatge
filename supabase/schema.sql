-- =====================================================================
--  Fitxatge Adhoc Cultura · Esquema de base de dades per a Supabase
--  Executa aquest fitxer sencer a Supabase > SQL Editor > New query.
--  Es pot tornar a executar: no esborra dades existents.
-- =====================================================================
--  Principis:
--  · Cap taula és accessible directament des del navegador (RLS sense
--    polítiques i permisos revocats). Tot passa per funcions RPC.
--  · Els PIN es guarden xifrats (bcrypt) i es comproven al servidor.
--  · 5 intents fallits de PIN bloquegen l'accés 10 minuts.
--  · Els registres no s'esborren mai: s'arxiven (deleted_at).
--  · Cada correcció queda al registre d'auditoria, que no es pot
--    modificar ni esborrar.
-- =====================================================================

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create schema if not exists app_private;
revoke all on schema app_private from public;

-- ---------------------------------------------------------------------
--  TAULES
-- ---------------------------------------------------------------------

create table if not exists public.app_settings (
  id               int primary key default 1 check (id = 1),
  admin_pin_hash   text not null,
  admin_pin_default boolean not null default true,
  failed_count     int not null default 0,
  locked_until     timestamptz,
  max_open_hours   int not null default 14
);

create table if not exists public.employees (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (length(trim(name)) > 0),
  initials     text not null,
  color        text not null default '#185FA5',
  bg           text not null default '#E6F1FB',
  pin_hash     text not null,
  active       boolean not null default true,
  failed_count int not null default 0,
  locked_until timestamptz,
  created_at   timestamptz not null default now()
);

create table if not exists public.sessions (
  token       uuid primary key default gen_random_uuid(),
  role        text not null check (role in ('employee','admin')),
  employee_id uuid references public.employees(id),
  expires_at  timestamptz not null,
  created_at  timestamptz not null default now()
);

create table if not exists public.entries (
  id          uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id),
  clock_in    timestamptz not null,
  clock_out   timestamptz,
  note        text,
  source      text not null default 'employee' check (source in ('employee','admin')),
  deleted_at  timestamptz,
  created_at  timestamptz not null default now(),
  constraint entries_out_after_in check (clock_out is null or clock_out > clock_in)
);
create index if not exists entries_emp_in on public.entries(employee_id, clock_in);
create unique index if not exists entries_one_open
  on public.entries(employee_id) where clock_out is null and deleted_at is null;

create table if not exists public.breaks (
  id          uuid primary key default gen_random_uuid(),
  entry_id    uuid not null references public.entries(id) on delete cascade,
  break_start timestamptz not null,
  break_end   timestamptz,
  constraint breaks_end_after_start check (break_end is null or break_end > break_start)
);
create index if not exists breaks_entry on public.breaks(entry_id);
create unique index if not exists breaks_one_open on public.breaks(entry_id) where break_end is null;

create table if not exists public.audit_log (
  id          bigserial primary key,
  entry_id    uuid references public.entries(id),
  employee_id uuid references public.employees(id),
  action      text not null,
  old_data    jsonb,
  new_data    jsonb,
  reason      text,
  changed_by  text not null,
  changed_at  timestamptz not null default now()
);
create index if not exists audit_changed_at on public.audit_log(changed_at desc);

-- El registre d'auditoria és només d'escriptura
create or replace function app_private.audit_immutable() returns trigger
language plpgsql as $$
begin
  raise exception 'El registre d''auditoria no es pot modificar ni esborrar';
end $$;

drop trigger if exists audit_log_immutable on public.audit_log;
create trigger audit_log_immutable before update or delete on public.audit_log
  for each row execute function app_private.audit_immutable();

-- Valors inicials: PIN d'administrador 123456 (l'app demana canviar-lo)
insert into public.app_settings (id, admin_pin_hash)
values (1, extensions.crypt('123456', extensions.gen_salt('bf')))
on conflict (id) do nothing;

-- ---------------------------------------------------------------------
--  SEGURETAT: cap accés directe a les taules
-- ---------------------------------------------------------------------
alter table public.app_settings enable row level security;
alter table public.employees    enable row level security;
alter table public.sessions     enable row level security;
alter table public.entries      enable row level security;
alter table public.breaks       enable row level security;
alter table public.audit_log    enable row level security;

revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

-- ---------------------------------------------------------------------
--  FUNCIONS INTERNES (no exposades a l'API)
-- ---------------------------------------------------------------------

create or replace function app_private.session_employee(p_token uuid)
returns public.employees
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  s public.sessions;
  e public.employees;
begin
  select * into s from sessions where token = p_token and expires_at > now();
  if not found or s.role <> 'employee' then
    raise exception 'SESSIO_INVALIDA';
  end if;
  select * into e from employees where id = s.employee_id and active;
  if not found then
    raise exception 'SESSIO_INVALIDA';
  end if;
  return e;
end $$;

create or replace function app_private.require_admin(p_token uuid)
returns void
language plpgsql stable security definer set search_path = public, extensions as $$
begin
  if not exists (select 1 from sessions
                 where token = p_token and role = 'admin' and expires_at > now()) then
    raise exception 'SESSIO_INVALIDA';
  end if;
end $$;

create or replace function app_private.entry_json(e public.entries)
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', e.id,
    'employee_id', e.employee_id,
    'clock_in', e.clock_in,
    'clock_out', e.clock_out,
    'note', e.note,
    'source', e.source,
    'breaks', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'start', b.break_start, 'end', b.break_end)
                       order by b.break_start)
      from breaks b where b.entry_id = e.id), '[]'::jsonb)
  )
$$;

create or replace function app_private.employee_json(e public.employees)
returns jsonb
language sql stable as $$
  select jsonb_build_object('id', e.id, 'name', e.name, 'initials', e.initials,
                            'color', e.color, 'bg', e.bg, 'active', e.active,
                            'locked', coalesce(e.locked_until > now(), false))
$$;

create or replace function app_private.initials(p_name text)
returns text
language sql immutable as $$
  select upper(left(a[1], 1) || coalesce(left(a[2], 1), ''))
  from (select regexp_split_to_array(trim(p_name), '\s+') as a) x
$$;

-- Comprova que una llista de pauses és coherent amb l'entrada i les desa
create or replace function app_private.replace_breaks(
  p_entry_id uuid, p_in timestamptz, p_out timestamptz, p_breaks jsonb)
returns void
language plpgsql security definer set search_path = public as $$
declare
  b        record;
  prev_end timestamptz := null;
  n_open   int := 0;
begin
  delete from breaks where entry_id = p_entry_id;
  if p_breaks is null or jsonb_typeof(p_breaks) <> 'array' then
    return;
  end if;
  for b in
    select (x->>'start')::timestamptz as s, nullif(x->>'end', '')::timestamptz as e
    from jsonb_array_elements(p_breaks) x
    order by (x->>'start')::timestamptz
  loop
    if b.s < p_in then raise exception 'PAUSA_ABANS_ENTRADA'; end if;
    if b.e is not null and b.e <= b.s then raise exception 'PAUSA_INCOHERENT'; end if;
    if p_out is not null and (b.e is null or b.e > p_out) then raise exception 'PAUSA_DESPRES_SORTIDA'; end if;
    if prev_end is not null and b.s < prev_end then raise exception 'PAUSES_SOLAPADES'; end if;
    if b.e is null then
      n_open := n_open + 1;
      if n_open > 1 then raise exception 'PAUSES_SOLAPADES'; end if;
    end if;
    insert into breaks(entry_id, break_start, break_end) values (p_entry_id, b.s, b.e);
    prev_end := coalesce(b.e, 'infinity'::timestamptz);
  end loop;
end $$;

-- ---------------------------------------------------------------------
--  API PÚBLICA · ACCÉS
-- ---------------------------------------------------------------------

create or replace function public.list_employees()
returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'initials', initials,
                                               'color', color, 'bg', bg) order by name), '[]'::jsonb)
  from employees where active
$$;

-- Retorna jsonb en lloc d'excepcions perquè el comptador d'intents es desi
create or replace function public.login_employee(p_employee_id uuid, p_pin text)
returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  e public.employees;
  t uuid;
begin
  select * into e from employees where id = p_employee_id and active for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'PIN_INCORRECTE');
  end if;
  if e.locked_until is not null and e.locked_until > now() then
    return jsonb_build_object('ok', false, 'error', 'BLOQUEJAT',
      'minutes', ceil(extract(epoch from e.locked_until - now()) / 60));
  end if;
  if e.pin_hash <> crypt(coalesce(p_pin, ''), e.pin_hash) then
    update employees set
      failed_count = case when failed_count + 1 >= 5 then 0 else failed_count + 1 end,
      locked_until = case when failed_count + 1 >= 5 then now() + interval '10 minutes' else null end
    where id = e.id;
    return jsonb_build_object('ok', false, 'error', 'PIN_INCORRECTE',
      'remaining', case when e.failed_count + 1 >= 5 then 0 else 5 - (e.failed_count + 1) end);
  end if;

  update employees set failed_count = 0, locked_until = null where id = e.id;
  delete from sessions where expires_at < now();
  insert into sessions(role, employee_id, expires_at)
  values ('employee', e.id, now() + interval '12 hours') returning token into t;

  return jsonb_build_object('ok', true, 'token', t, 'employee', app_private.employee_json(e));
end $$;

create or replace function public.login_admin(p_pin text)
returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  s public.app_settings;
  t uuid;
begin
  select * into s from app_settings where id = 1 for update;
  if s.locked_until is not null and s.locked_until > now() then
    return jsonb_build_object('ok', false, 'error', 'BLOQUEJAT',
      'minutes', ceil(extract(epoch from s.locked_until - now()) / 60));
  end if;
  if s.admin_pin_hash <> crypt(coalesce(p_pin, ''), s.admin_pin_hash) then
    update app_settings set
      failed_count = case when failed_count + 1 >= 5 then 0 else failed_count + 1 end,
      locked_until = case when failed_count + 1 >= 5 then now() + interval '10 minutes' else null end
    where id = 1;
    return jsonb_build_object('ok', false, 'error', 'PIN_INCORRECTE',
      'remaining', case when s.failed_count + 1 >= 5 then 0 else 5 - (s.failed_count + 1) end);
  end if;

  update app_settings set failed_count = 0, locked_until = null where id = 1;
  delete from sessions where expires_at < now();
  insert into sessions(role, expires_at) values ('admin', now() + interval '8 hours') returning token into t;

  return jsonb_build_object('ok', true, 'token', t, 'pin_default', s.admin_pin_default);
end $$;

create or replace function public.logout(p_token uuid)
returns void
language sql volatile security definer set search_path = public as $$
  delete from sessions where token = p_token
$$;

-- ---------------------------------------------------------------------
--  API PÚBLICA · TREBALLADOR/A
-- ---------------------------------------------------------------------

create or replace function public.emp_state(p_token uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  e  public.employees := app_private.session_employee(p_token);
  op public.entries;
  mx int;
begin
  select * into op from entries
  where employee_id = e.id and clock_out is null and deleted_at is null;
  select max_open_hours into mx from app_settings where id = 1;

  return jsonb_build_object(
    'employee', app_private.employee_json(e),
    'open_entry', case when op.id is null then null else app_private.entry_json(op) end,
    'stale', op.id is not null and op.clock_in < now() - make_interval(hours => mx),
    'entries', coalesce((
      select jsonb_agg(app_private.entry_json(x) order by x.clock_in desc)
      from entries x
      where x.employee_id = e.id and x.deleted_at is null
        and x.clock_in >= now() - interval '35 days'), '[]'::jsonb)
  );
end $$;

create or replace function public.emp_entries(p_token uuid, p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  e public.employees := app_private.session_employee(p_token);
begin
  return coalesce((
    select jsonb_agg(app_private.entry_json(x) order by x.clock_in)
    from entries x
    where x.employee_id = e.id and x.deleted_at is null
      and x.clock_in >= p_from and x.clock_in < p_to), '[]'::jsonb);
end $$;

create or replace function public.emp_clock_in(p_token uuid, p_note text default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  e public.employees := app_private.session_employee(p_token);
  n public.entries;
begin
  if exists (select 1 from entries where employee_id = e.id and clock_out is null and deleted_at is null) then
    raise exception 'JA_DINS';
  end if;
  insert into entries(employee_id, clock_in, note, source)
  values (e.id, now(), nullif(trim(p_note), ''), 'employee') returning * into n;
  return app_private.entry_json(n);
end $$;

create or replace function public.emp_clock_out(p_token uuid)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  e  public.employees := app_private.session_employee(p_token);
  op public.entries;
  mx int;
begin
  select * into op from entries
  where employee_id = e.id and clock_out is null and deleted_at is null for update;
  if not found then raise exception 'NO_DINS'; end if;
  select max_open_hours into mx from app_settings where id = 1;
  if op.clock_in < now() - make_interval(hours => mx) then
    raise exception 'OBERT_ANTIC';
  end if;
  update breaks set break_end = now() where entry_id = op.id and break_end is null;
  update entries set clock_out = now() where id = op.id returning * into op;
  return app_private.entry_json(op);
end $$;

-- Tancar un fitxatge oblidat indicant l'hora real de sortida (queda auditat)
create or replace function public.emp_close_stale(p_token uuid, p_clock_out timestamptz, p_reason text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  e   public.employees := app_private.session_employee(p_token);
  op  public.entries;
  old jsonb;
begin
  if coalesce(trim(p_reason), '') = '' then raise exception 'MOTIU_OBLIGATORI'; end if;
  select * into op from entries
  where employee_id = e.id and clock_out is null and deleted_at is null for update;
  if not found then raise exception 'NO_DINS'; end if;
  if p_clock_out <= op.clock_in or p_clock_out > now() then raise exception 'HORA_INCOHERENT'; end if;

  old := app_private.entry_json(op);
  delete from breaks where entry_id = op.id and break_start >= p_clock_out;
  update breaks set break_end = p_clock_out
   where entry_id = op.id and (break_end is null or break_end > p_clock_out);
  update entries set clock_out = p_clock_out where id = op.id returning * into op;

  insert into audit_log(entry_id, employee_id, action, old_data, new_data, reason, changed_by)
  values (op.id, e.id, 'close_stale', old, app_private.entry_json(op), trim(p_reason), e.name);
  return app_private.entry_json(op);
end $$;

create or replace function public.emp_break_start(p_token uuid)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  e  public.employees := app_private.session_employee(p_token);
  op public.entries;
begin
  select * into op from entries
  where employee_id = e.id and clock_out is null and deleted_at is null;
  if not found then raise exception 'NO_DINS'; end if;
  if exists (select 1 from breaks where entry_id = op.id and break_end is null) then
    raise exception 'JA_EN_PAUSA';
  end if;
  insert into breaks(entry_id, break_start) values (op.id, now());
  return app_private.entry_json(op);
end $$;

create or replace function public.emp_break_end(p_token uuid)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  e  public.employees := app_private.session_employee(p_token);
  op public.entries;
begin
  select * into op from entries
  where employee_id = e.id and clock_out is null and deleted_at is null;
  if not found then raise exception 'NO_DINS'; end if;
  update breaks set break_end = now() where entry_id = op.id and break_end is null;
  if not found then raise exception 'NO_EN_PAUSA'; end if;
  return app_private.entry_json(op);
end $$;

create or replace function public.emp_set_note(p_token uuid, p_note text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  e  public.employees := app_private.session_employee(p_token);
  op public.entries;
begin
  update entries set note = nullif(trim(p_note), '')
  where employee_id = e.id and clock_out is null and deleted_at is null
  returning * into op;
  if not found then raise exception 'NO_DINS'; end if;
  return app_private.entry_json(op);
end $$;

-- ---------------------------------------------------------------------
--  API PÚBLICA · ADMINISTRACIÓ
-- ---------------------------------------------------------------------

create or replace function public.admin_overview(p_token uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  mx int;
  s  public.app_settings;
begin
  perform app_private.require_admin(p_token);
  select * into s from app_settings where id = 1;
  mx := s.max_open_hours;
  return jsonb_build_object(
    'pin_default', s.admin_pin_default,
    'max_open_hours', mx,
    'employees', coalesce((select jsonb_agg(app_private.employee_json(x) order by x.active desc, x.name)
                           from employees x), '[]'::jsonb),
    'open_entries', coalesce((select jsonb_agg(app_private.entry_json(x))
                              from entries x where x.clock_out is null and x.deleted_at is null), '[]'::jsonb)
  );
end $$;

create or replace function public.admin_entries(p_token uuid, p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app_private.require_admin(p_token);
  return coalesce((
    select jsonb_agg(app_private.entry_json(x) order by x.clock_in)
    from entries x
    where x.deleted_at is null and x.clock_in >= p_from and x.clock_in < p_to), '[]'::jsonb);
end $$;

create or replace function public.admin_save_employee(
  p_token uuid, p_id uuid, p_name text, p_color text, p_bg text, p_pin text default null)
returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  e   public.employees;
  old jsonb;
begin
  perform app_private.require_admin(p_token);
  if coalesce(trim(p_name), '') = '' then raise exception 'NOM_OBLIGATORI'; end if;
  if p_pin is not null and p_pin <> '' and p_pin !~ '^\d{4}$' then raise exception 'PIN_FORMAT'; end if;

  if p_id is null then
    if coalesce(p_pin, '') = '' then raise exception 'PIN_FORMAT'; end if;
    insert into employees(name, initials, color, bg, pin_hash)
    values (trim(p_name), app_private.initials(p_name), p_color, p_bg, crypt(p_pin, gen_salt('bf')))
    returning * into e;
    insert into audit_log(employee_id, action, new_data, changed_by)
    values (e.id, 'employee_create', app_private.employee_json(e), 'admin');
  else
    select * into e from employees where id = p_id for update;
    if not found then raise exception 'NO_TROBAT'; end if;
    old := app_private.employee_json(e);
    update employees set
      name = trim(p_name),
      initials = app_private.initials(p_name),
      color = p_color,
      bg = p_bg,
      pin_hash = case when coalesce(p_pin, '') <> '' then crypt(p_pin, gen_salt('bf')) else pin_hash end,
      failed_count = case when coalesce(p_pin, '') <> '' then 0 else failed_count end,
      locked_until = case when coalesce(p_pin, '') <> '' then null else locked_until end
    where id = p_id returning * into e;
    insert into audit_log(employee_id, action, old_data, new_data, reason, changed_by)
    values (e.id, 'employee_update', old, app_private.employee_json(e),
            case when coalesce(p_pin, '') <> '' then 'PIN restablert' end, 'admin');
  end if;
  return app_private.employee_json(e);
end $$;

create or replace function public.admin_set_employee_active(p_token uuid, p_id uuid, p_active boolean)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  e public.employees;
begin
  perform app_private.require_admin(p_token);
  if not p_active and exists (select 1 from entries where employee_id = p_id
                              and clock_out is null and deleted_at is null) then
    raise exception 'TE_FITXATGE_OBERT';
  end if;
  update employees set active = p_active where id = p_id returning * into e;
  if not found then raise exception 'NO_TROBAT'; end if;
  if not p_active then delete from sessions where employee_id = p_id; end if;
  insert into audit_log(employee_id, action, new_data, changed_by)
  values (e.id, case when p_active then 'employee_activate' else 'employee_deactivate' end,
          app_private.employee_json(e), 'admin');
  return app_private.employee_json(e);
end $$;

-- Crea (p_id nul) o corregeix un fitxatge. El motiu és obligatori.
create or replace function public.admin_save_entry(
  p_token uuid, p_id uuid, p_employee_id uuid, p_clock_in timestamptz,
  p_clock_out timestamptz, p_note text, p_breaks jsonb, p_reason text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  x   public.entries;
  old jsonb;
begin
  perform app_private.require_admin(p_token);
  if coalesce(trim(p_reason), '') = '' then raise exception 'MOTIU_OBLIGATORI'; end if;
  if p_clock_in is null or p_clock_in > now() then raise exception 'HORA_INCOHERENT'; end if;
  if p_clock_out is not null and (p_clock_out <= p_clock_in or p_clock_out > now()) then
    raise exception 'HORA_INCOHERENT';
  end if;

  if p_id is null then
    insert into entries(employee_id, clock_in, clock_out, note, source)
    values (p_employee_id, p_clock_in, p_clock_out, nullif(trim(p_note), ''), 'admin')
    returning * into x;
  else
    select * into x from entries where id = p_id and deleted_at is null for update;
    if not found then raise exception 'NO_TROBAT'; end if;
    old := app_private.entry_json(x);
    update entries set clock_in = p_clock_in, clock_out = p_clock_out, note = nullif(trim(p_note), '')
    where id = p_id returning * into x;
  end if;

  perform app_private.replace_breaks(x.id, x.clock_in, x.clock_out, p_breaks);

  insert into audit_log(entry_id, employee_id, action, old_data, new_data, reason, changed_by)
  values (x.id, x.employee_id, case when p_id is null then 'create' else 'update' end,
          old, app_private.entry_json(x), trim(p_reason), 'admin');
  return app_private.entry_json(x);
exception
  when unique_violation then raise exception 'JA_DINS';
end $$;

create or replace function public.admin_delete_entry(p_token uuid, p_id uuid, p_reason text)
returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  x public.entries;
begin
  perform app_private.require_admin(p_token);
  if coalesce(trim(p_reason), '') = '' then raise exception 'MOTIU_OBLIGATORI'; end if;
  update entries set deleted_at = now() where id = p_id and deleted_at is null returning * into x;
  if not found then raise exception 'NO_TROBAT'; end if;
  insert into audit_log(entry_id, employee_id, action, old_data, reason, changed_by)
  values (x.id, x.employee_id, 'delete', app_private.entry_json(x), trim(p_reason), 'admin');
end $$;

create or replace function public.admin_audit(p_token uuid, p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform app_private.require_admin(p_token);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', a.id, 'entry_id', a.entry_id, 'employee_id', a.employee_id,
      'employee_name', e.name, 'action', a.action, 'old_data', a.old_data,
      'new_data', a.new_data, 'reason', a.reason, 'changed_by', a.changed_by,
      'changed_at', a.changed_at) order by a.changed_at desc)
    from audit_log a left join employees e on e.id = a.employee_id
    where a.changed_at >= p_from and a.changed_at < p_to), '[]'::jsonb);
end $$;

create or replace function public.admin_change_pin(p_token uuid, p_current text, p_new text)
returns void
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  s public.app_settings;
begin
  perform app_private.require_admin(p_token);
  select * into s from app_settings where id = 1 for update;
  if s.admin_pin_hash <> crypt(coalesce(p_current, ''), s.admin_pin_hash) then
    raise exception 'PIN_INCORRECTE';
  end if;
  if p_new !~ '^\d{6}$' then raise exception 'PIN_ADMIN_FORMAT'; end if;
  update app_settings set admin_pin_hash = crypt(p_new, gen_salt('bf')), admin_pin_default = false
  where id = 1;
  insert into audit_log(action, changed_by, reason) values ('admin_pin_change', 'admin', 'PIN d''administració canviat');
end $$;

-- ---------------------------------------------------------------------
--  PERMISOS: només les funcions públiques són invocables
-- ---------------------------------------------------------------------
revoke all on all functions in schema public      from public, anon, authenticated;
revoke all on all functions in schema app_private from public, anon, authenticated;

grant execute on function
  public.list_employees(),
  public.login_employee(uuid, text),
  public.login_admin(text),
  public.logout(uuid),
  public.emp_state(uuid),
  public.emp_entries(uuid, timestamptz, timestamptz),
  public.emp_clock_in(uuid, text),
  public.emp_clock_out(uuid),
  public.emp_close_stale(uuid, timestamptz, text),
  public.emp_break_start(uuid),
  public.emp_break_end(uuid),
  public.emp_set_note(uuid, text),
  public.admin_overview(uuid),
  public.admin_entries(uuid, timestamptz, timestamptz),
  public.admin_save_employee(uuid, uuid, text, text, text, text),
  public.admin_set_employee_active(uuid, uuid, boolean),
  public.admin_save_entry(uuid, uuid, uuid, timestamptz, timestamptz, text, jsonb, text),
  public.admin_delete_entry(uuid, uuid, text),
  public.admin_audit(uuid, timestamptz, timestamptz),
  public.admin_change_pin(uuid, text, text)
to anon, authenticated;
