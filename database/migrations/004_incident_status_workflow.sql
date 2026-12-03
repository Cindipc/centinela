-- 004_incident_status_workflow.sql
-- Flujo Reportado -> Asignado -> En atencion -> Resuelto e historial consultable.

-- 1. Reemplazo del enum incident_status.
do $$
begin
  if exists (
    select 1
    from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public' and t.typname = 'incident_status'
  ) and not exists (
    select 1
    from pg_enum e
    join pg_type t on t.oid = e.enumtypid
    join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public'
      and t.typname = 'incident_status'
      and e.enumlabel = 'reportado'
  ) then
    if not exists (
      select 1
      from pg_type t
      join pg_namespace n on n.oid = t.typnamespace
      where n.nspname = 'public' and t.typname = 'incident_status_v2'
    ) then
      create type public.incident_status_v2 as enum (
        'reportado',
        'asignado',
        'en_atencion',
        'resuelto'
      );
    end if;

    -- Conserva el motivo cuando el cierre anterior era "falsa alarma".
    update public.incidents
       set resolution_note = coalesce(
         nullif(btrim(resolution_note), ''),
         'Reporte cerrado como falsa alarma.'
       )
     where status = 'falsa_alarma';

    -- La funcion devuelve el enum y bloquea el DROP TYPE.
    drop function if exists public.incidents_nearby(
      uuid, double precision, double precision, double precision, integer
    );

    alter table public.incidents alter column status drop default;

    alter table public.incidents
      alter column status type public.incident_status_v2
      using (
        case status::text
          when 'pendiente' then 'reportado'
          when 'en_proceso' then 'en_atencion'
          when 'falsa_alarma' then 'resuelto'
          else status::text
        end
      )::public.incident_status_v2;

    -- Migration 002 puede haber creado el historial con el enum anterior.
    if to_regclass('public.incident_status_history') is not null then
      perform 1;
      if exists (
        select 1 from information_schema.columns
        where table_schema = 'public'
          and table_name = 'incident_status_history'
          and column_name = 'from_status'
          and udt_name = 'incident_status'
      ) then
        alter table public.incident_status_history
          alter column from_status type public.incident_status_v2
          using (
            case from_status::text
              when 'pendiente' then 'reportado'
              when 'en_proceso' then 'en_atencion'
              when 'falsa_alarma' then 'resuelto'
              else from_status::text
            end
          )::public.incident_status_v2;
      end if;
      if exists (
        select 1 from information_schema.columns
        where table_schema = 'public'
          and table_name = 'incident_status_history'
          and column_name = 'to_status'
          and udt_name = 'incident_status'
      ) then
        alter table public.incident_status_history
          alter column to_status type public.incident_status_v2
          using (
            case to_status::text
              when 'pendiente' then 'reportado'
              when 'en_proceso' then 'en_atencion'
              when 'falsa_alarma' then 'resuelto'
              else to_status::text
            end
          )::public.incident_status_v2;
      end if;
    end if;

    alter table public.incidents alter column status set default 'reportado';

    drop view if exists public.incidents_map;
    drop type public.incident_status;
    alter type public.incident_status_v2 rename to incident_status;
  end if;
end $$;

-- Normaliza registros historicos para que cumplan el flujo.
update public.incidents
   set status = (
     case
       when status = 'reportado' and assigned_to is not null then 'asignado'
       when status in ('asignado', 'en_atencion') and assigned_to is null then 'reportado'
       else status::text
     end
   )::public.incident_status;

-- 2. Historial de cambios de estado.
create table if not exists public.incident_status_history (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  incident_id uuid not null references public.incidents(id) on delete cascade,
  from_status public.incident_status,
  to_status public.incident_status not null,
  changed_by uuid references public.profiles(id) on delete set null,
  assigned_to uuid references public.profiles(id) on delete set null,
  note text,
  created_at timestamptz not null default now()
);

-- Compatibilidad con la tabla homónima de la migración de evidencias 002.
alter table public.incident_status_history
  add column if not exists organization_id uuid references public.organizations(id) on delete cascade,
  add column if not exists assigned_to uuid references public.profiles(id) on delete set null;

update public.incident_status_history h
   set organization_id = i.organization_id
  from public.incidents i
 where h.incident_id = i.id
   and h.organization_id is null;

alter table public.incident_status_history
  alter column organization_id set not null;

create index if not exists idx_incident_status_history_incident
  on public.incident_status_history (incident_id, created_at);

create index if not exists idx_incident_status_history_org
  on public.incident_status_history (organization_id, created_at desc);

-- Punto de partida para reportes creados antes de esta migracion.
insert into public.incident_status_history (
  organization_id, incident_id, from_status, to_status,
  changed_by, assigned_to, note, created_at
)
select
  i.organization_id,
  i.id,
  null,
  i.status,
  coalesce(i.reported_by, i.assigned_to),
  i.assigned_to,
  case
    when i.status = 'resuelto' then coalesce(
      nullif(btrim(i.resolution_note), ''),
      'Estado migrado desde el sistema anterior.'
    )
    else 'Estado migrado desde el sistema anterior.'
  end,
  coalesce(i.created_at, now())
from public.incidents i
where i.organization_id is not null
  and not exists (
    select 1
    from public.incident_status_history h
    where h.incident_id = i.id
  );

-- 3. Reglas del flujo y registro automatico del historial.
create or replace function public.enforce_incident_workflow()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_old public.incident_status;
  v_new public.incident_status;
  v_transition_ok boolean;
begin
  if tg_op = 'INSERT' then
    if new.status is null then
      new.status := 'reportado';
    end if;

    if new.status = 'reportado' and new.assigned_to is not null then
      new.status := 'asignado';
    end if;

    if new.status in ('asignado', 'en_atencion') and new.assigned_to is null then
      raise exception 'Asigna un responsable antes de marcar el reporte como "%"', new.status;
    end if;

    if new.status = 'resuelto' then
      if coalesce(btrim(new.resolution_note), '') = '' then
        raise exception 'Registra una nota de resolucion antes de cerrar el reporte';
      end if;
      new.resolved_at := coalesce(new.resolved_at, now());
    else
      new.resolved_at := null;
    end if;

    new.updated_at := coalesce(new.updated_at, now());
    return new;
  end if;

  v_old := old.status;
  v_new := new.status;

  if v_new is null then
    raise exception 'El estado del reporte no puede ser nulo';
  end if;

  if v_new is distinct from v_old then
    v_transition_ok :=
      (v_old = 'reportado' and v_new in ('asignado', 'en_atencion', 'resuelto')) or
      (v_old = 'asignado' and v_new in ('reportado', 'en_atencion', 'resuelto')) or
      (v_old = 'en_atencion' and v_new in ('asignado', 'resuelto')) or
      (v_old = 'resuelto' and v_new in ('reportado', 'asignado', 'en_atencion'));

    if not v_transition_ok then
      raise exception 'Transicion de estado no permitida: % -> %', v_old, v_new;
    end if;
  end if;

  if v_new = 'reportado' and new.assigned_to is not null then
    new.status := 'asignado';
    v_new := 'asignado';
  end if;

  if v_new in ('asignado', 'en_atencion') and new.assigned_to is null then
    raise exception 'Asigna un responsable antes de marcar el reporte como "%"', v_new;
  end if;

  if v_new = 'resuelto' and v_old is distinct from 'resuelto' then
    if coalesce(btrim(new.resolution_note), '') = '' then
      raise exception 'Registra una nota de resolucion antes de cerrar el reporte';
    end if;
  end if;

  if v_new = 'resuelto' then
    if v_old is distinct from 'resuelto' then
      new.resolved_at := coalesce(new.resolved_at, now());
    end if;
  else
    new.resolved_at := null;
  end if;

  new.updated_at := now();
  return new;
end $$;

create or replace function public.record_incident_status_history()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.incident_status_history (
      organization_id, incident_id, from_status, to_status,
      changed_by, assigned_to, note, created_at
    ) values (
      new.organization_id,
      new.id,
      null,
      new.status,
      coalesce(auth.uid(), new.reported_by),
      new.assigned_to,
      case
        when new.status = 'resuelto' then nullif(btrim(new.resolution_note), '')
        else null
      end,
      coalesce(new.created_at, now())
    );
  elsif new.status is distinct from old.status then
    insert into public.incident_status_history (
      organization_id, incident_id, from_status, to_status,
      changed_by, assigned_to, note, created_at
    ) values (
      new.organization_id,
      new.id,
      old.status,
      new.status,
      auth.uid(),
      new.assigned_to,
      case
        when new.status = 'resuelto' then nullif(btrim(new.resolution_note), '')
        else null
      end,
      now()
    );
  end if;

  return new;
end $$;

drop trigger if exists trg_05_incident_workflow on public.incidents;
create trigger trg_05_incident_workflow
  before insert or update on public.incidents
  for each row execute function public.enforce_incident_workflow();

drop trigger if exists trg_15_incident_status_history on public.incidents;
create trigger trg_15_incident_status_history
  after insert or update on public.incidents
  for each row execute function public.record_incident_status_history();

-- 4. RLS del historial: reportante, admin de la universidad y staff del tipo.
alter table public.incident_status_history enable row level security;

drop policy if exists "incident_history_select_superadmin" on public.incident_status_history;
drop policy if exists "incident_history_select_admin" on public.incident_status_history;
drop policy if exists "incident_history_select_own" on public.incident_status_history;
drop policy if exists "incident_history_select_seguridad" on public.incident_status_history;
drop policy if exists "incident_history_select_ti" on public.incident_status_history;

create policy "incident_history_select_superadmin" on public.incident_status_history
  for select using (public.is_superadmin());

create policy "incident_history_select_admin" on public.incident_status_history
  for select using (
    organization_id = public.current_org_id()
    and public.current_role()::text = 'admin'
  );

create policy "incident_history_select_own" on public.incident_status_history
  for select using (
    exists (
      select 1
      from public.incidents i
      where i.id = incident_id
        and i.reported_by = auth.uid()
    )
  );

create policy "incident_history_select_seguridad" on public.incident_status_history
  for select using (
    organization_id = public.current_org_id()
    and public.current_role()::text = 'seguridad'
    and exists (
      select 1
      from public.incidents i
      where i.id = incident_id
        and i.type = 'seguridad'
    )
  );

create policy "incident_history_select_ti" on public.incident_status_history
  for select using (
    organization_id = public.current_org_id()
    and public.current_role()::text = 'ti'
    and exists (
      select 1
      from public.incidents i
      where i.id = incident_id
        and i.type = 'equipo'
    )
  );

grant select on public.incident_status_history to authenticated;
revoke insert, update, delete on public.incident_status_history from anon, authenticated;

-- 5. Funciones que dependian del enum o de los estados anteriores.
create or replace function public.platform_stats()
returns jsonb
language plpgsql
security definer
stable
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null and not public.is_superadmin() then
    raise exception 'Solo un superadmin puede consultar las estadisticas globales';
  end if;

  return jsonb_build_object(
    'organizations', (select count(*) from public.organizations),
    'organizations_active', (select count(*) from public.organizations where status = 'activa'),
    'licenses_active', (
      select count(distinct l.organization_id) from public.licenses l
      where public.effective_license_status(l.status, l.start_date, l.end_date) = 'activa'
    ),
    'licenses_expired', (
      select count(distinct l.organization_id) from public.licenses l
      where public.effective_license_status(l.status, l.start_date, l.end_date) = 'vencida'
    ),
    'licenses_suspended', (
      select count(distinct l.organization_id) from public.licenses l
      where public.effective_license_status(l.status, l.start_date, l.end_date) = 'suspendida'
    ),
    'licenses_pending', (
      select count(distinct l.organization_id) from public.licenses l
      where public.effective_license_status(l.status, l.start_date, l.end_date) = 'pendiente'
    ),
    'admins', (select count(*) from public.profiles where role::text = 'admin'),
    'users', (select count(*) from public.profiles where role::text = 'usuario'),
    'profiles', (select count(*) from public.profiles),
    'incidents', (select count(*) from public.incidents),
    'open_incidents', (
      select count(*) from public.incidents
      where status <> 'resuelto'
    ),
    'panic_alerts_active', (select count(*) from public.panic_alerts where status = 'activo'),
    'equipment', (select count(*) from public.equipment)
  );
end $$;

create or replace function public.incidents_nearby(
  p_org uuid,
  p_lat double precision,
  p_lng double precision,
  p_radius_m double precision default 500,
  p_limit integer default 50
)
returns table (
  id uuid,
  code text,
  title text,
  type public.incident_type,
  priority public.incident_priority,
  status public.incident_status,
  zone_id uuid,
  zone_name text,
  created_at timestamptz,
  distance_m double precision
)
language plpgsql
security definer
stable
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null and not public.is_superadmin() and p_org <> public.current_org_id() then
    raise exception 'No puedes consultar otra universidad';
  end if;

  return query
  select
    i.id, i.code, i.title, i.type, i.priority, i.status,
    i.zone_id, z.name,
    i.created_at,
    st_distance(
      i.location,
      st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography
    ) as distance_m
  from public.incidents i
  left join public.zones z on z.id = i.zone_id
  where i.organization_id = p_org
    and i.location is not null
    and st_dwithin(
      i.location,
      st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography,
      p_radius_m
    )
  order by distance_m
  limit greatest(1, least(p_limit, 500));
end $$;

create or replace function public.incident_hotspots(
  p_org uuid,
  p_radius_m double precision default 250,
  p_min_points integer default 3,
  p_days integer default 30
)
returns table (
  cluster_id integer,
  incident_count integer,
  center_lat double precision,
  center_lng double precision,
  first_incident timestamptz,
  last_incident timestamptz
)
language plpgsql
security definer
stable
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null and not public.is_superadmin() and p_org <> public.current_org_id() then
    raise exception 'No puedes consultar otra universidad';
  end if;

  return query
  with points as (
    select
      i.id,
      i.created_at,
      st_transform(i.location::geometry, 3857) as geom
    from public.incidents i
    where i.organization_id = p_org
      and i.location is not null
      and i.status <> 'resuelto'
      and i.created_at >= now() - make_interval(days => greatest(1, p_days))
  ),
  clustered as (
    select
      p.*,
      st_clusterdbscan(p.geom, eps := p_radius_m, minpoints := greatest(2, p_min_points))
        over () as cid
    from points p
  )
  select
    c.cid::integer as cluster_id,
    count(*)::integer as incident_count,
    st_y(st_transform(st_centroid(st_collect(c.geom)), 4326)) as center_lat,
    st_x(st_transform(st_centroid(st_collect(c.geom)), 4326)) as center_lng,
    min(c.created_at) as first_incident,
    max(c.created_at) as last_incident
  from clustered c
  where c.cid is not null
  group by c.cid
  order by incident_count desc;
end $$;

create or replace function public.zone_incident_stats(
  p_org uuid,
  p_days integer default 30
)
returns table (
  zone_id uuid,
  zone_name text,
  building text,
  total_incidents bigint,
  security_incidents bigint,
  equipment_incidents bigint,
  open_incidents bigint,
  last_incident timestamptz,
  latitude double precision,
  longitude double precision
)
language plpgsql
security definer
stable
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null and not public.is_superadmin() and p_org <> public.current_org_id() then
    raise exception 'No puedes consultar otra universidad';
  end if;

  return query
  select
    z.id,
    z.name,
    z.building,
    count(i.id) as total_incidents,
    count(i.id) filter (where i.type = 'seguridad') as security_incidents,
    count(i.id) filter (where i.type = 'equipo') as equipment_incidents,
    count(i.id) filter (where i.status <> 'resuelto') as open_incidents,
    max(i.created_at) as last_incident,
    st_y(z.location::geometry) as latitude,
    st_x(z.location::geometry) as longitude
  from public.zones z
  left join public.incidents i
    on i.zone_id = z.id
   and i.created_at >= now() - make_interval(days => greatest(1, p_days))
  where z.organization_id = p_org
  group by z.id, z.name, z.building, z.location
  order by total_incidents desc, z.name;
end $$;

create or replace function public.incident_daily_stats(
  p_org uuid,
  p_days integer default 180
)
returns table (
  day date,
  total bigint,
  security bigint,
  equipment bigint,
  critical bigint,
  resolved bigint
)
language plpgsql
security definer
stable
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null and not public.is_superadmin() and p_org <> public.current_org_id() then
    raise exception 'No puedes consultar otra universidad';
  end if;

  return query
  select
    (i.created_at at time zone 'UTC')::date as day,
    count(*) as total,
    count(*) filter (where i.type = 'seguridad') as security,
    count(*) filter (where i.type = 'equipo') as equipment,
    count(*) filter (where i.priority = 'critical') as critical,
    count(*) filter (where i.status = 'resuelto') as resolved
  from public.incidents i
  where i.organization_id = p_org
    and i.created_at >= now() - make_interval(days => greatest(1, p_days))
  group by 1
  order by 1;
end $$;

revoke all on function public.platform_stats() from public;
revoke all on function public.incidents_nearby(
  uuid, double precision, double precision, double precision, integer
) from public;
revoke all on function public.incident_hotspots(
  uuid, double precision, integer, integer
) from public;
revoke all on function public.zone_incident_stats(uuid, integer) from public;
revoke all on function public.incident_daily_stats(uuid, integer) from public;

grant execute on function public.platform_stats() to authenticated, service_role;
grant execute on function public.incidents_nearby(
  uuid, double precision, double precision, double precision, integer
) to authenticated, service_role;
grant execute on function public.incident_hotspots(
  uuid, double precision, integer, integer
) to authenticated, service_role;
grant execute on function public.zone_incident_stats(uuid, integer) to authenticated, service_role;
grant execute on function public.incident_daily_stats(uuid, integer) to authenticated, service_role;
