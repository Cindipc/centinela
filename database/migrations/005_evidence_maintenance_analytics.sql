-- Evidence, incident notifications, and preventive maintenance.
-- Safe to apply after migrations 003 and 004. Existing evidence/history tables
-- from the earlier evidence migration are extended instead of duplicated.

alter table public.incidents
  add column if not exists location_accuracy_m numeric,
  add column if not exists location_source text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.incidents'::regclass
      and conname = 'incidents_location_source_check'
  ) then
    alter table public.incidents
      add constraint incidents_location_source_check
      check (location_source in ('gps', 'manual', 'zona'));
  end if;
end
$$;

-- Keep status history compatible with either the UUID id from migration 002
-- or the bigint id created by migration 004.
alter table public.incident_status_history
  add column if not exists organization_id uuid references public.organizations(id) on delete cascade,
  add column if not exists assigned_to uuid references public.profiles(id) on delete set null;

update public.incident_status_history h
   set organization_id = i.organization_id
  from public.incidents i
 where i.id = h.incident_id
   and h.organization_id is null;

alter table public.incident_status_history
  alter column organization_id set not null;

-- Private evidence metadata; files themselves live in Supabase Storage.
create table if not exists public.incident_evidence (
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null references public.incidents(id) on delete cascade,
  organization_id uuid references public.organizations(id) on delete cascade,
  uploaded_by uuid not null default auth.uid() references public.profiles(id),
  storage_path text not null unique,
  file_name text,
  mime_type text not null,
  size_bytes integer not null,
  caption text,
  created_at timestamptz not null default now()
);

alter table public.incident_evidence
  add column if not exists organization_id uuid references public.organizations(id) on delete cascade,
  add column if not exists uploaded_by uuid references public.profiles(id),
  add column if not exists mime_type text,
  add column if not exists file_name text,
  add column if not exists size_bytes integer,
  add column if not exists caption text;

do $$
declare
  v_id_type text;
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'incident_evidence'
      and column_name = 'status_history_id'
  ) then
    select format_type(a.atttypid, a.atttypmod)
      into v_id_type
    from pg_attribute a
    where a.attrelid = 'public.incident_status_history'::regclass
      and a.attname = 'id'
      and not a.attisdropped;

    execute format(
      'alter table public.incident_evidence add column status_history_id %s references public.incident_status_history(id) on delete set null',
      v_id_type
    );
  end if;
end
$$;

update public.incident_evidence e
   set organization_id = i.organization_id
  from public.incidents i
 where i.id = e.incident_id
   and e.organization_id is null;

update public.incident_evidence
   set file_name = split_part(storage_path, '/', array_length(string_to_array(storage_path, '/'), 1))
 where file_name is null;

alter table public.incident_evidence
  alter column organization_id set not null,
  alter column file_name set not null,
  alter column uploaded_by set default auth.uid();

create index if not exists idx_incident_evidence_incident
  on public.incident_evidence (incident_id, created_at);
create index if not exists idx_incident_evidence_org
  on public.incident_evidence (organization_id, created_at desc);

create or replace function public.prepare_incident_evidence()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_org uuid;
begin
  select organization_id into v_org
  from public.incidents
  where id = new.incident_id
  for update;

  if v_org is null then
    raise exception 'La incidencia no existe o no tiene universidad.';
  end if;
  new.organization_id := v_org;

  if new.uploaded_by is null then
    new.uploaded_by := auth.uid();
  end if;
  if new.uploaded_by is null then
    raise exception 'No se pudo identificar quién subió la evidencia.';
  end if;
  if new.size_bytes is null or new.size_bytes < 1 or new.size_bytes > 5242880 then
    raise exception 'Cada evidencia debe pesar entre 1 byte y 5 MB.';
  end if;
  if new.mime_type is null or new.mime_type not in ('image/jpeg', 'image/png', 'image/webp') then
    raise exception 'Formato de evidencia no permitido.';
  end if;
  if new.storage_path not like new.incident_id::text || '/%' then
    raise exception 'La evidencia debe guardarse bajo la carpeta de su incidencia.';
  end if;
  if new.file_name is null then
    new.file_name := split_part(new.storage_path, '/', array_length(string_to_array(new.storage_path, '/'), 1));
  end if;
  if char_length(new.file_name) > 255 then
    raise exception 'El nombre del archivo supera el límite permitido.';
  end if;

  if (select count(*) from public.incident_evidence where incident_id = new.incident_id) >= 5 then
    raise exception 'Máximo 5 fotos de evidencia por incidencia.';
  end if;

  if new.status_history_id is null then
    select id into new.status_history_id
    from public.incident_status_history
    where incident_id = new.incident_id
    order by created_at desc
    limit 1;
  end if;
  return new;
end
$$;

drop trigger if exists trg_prepare_incident_evidence on public.incident_evidence;
create trigger trg_prepare_incident_evidence
  before insert on public.incident_evidence
  for each row execute function public.prepare_incident_evidence();

alter table public.incident_evidence enable row level security;
drop policy if exists "evidence_select" on public.incident_evidence;
drop policy if exists "incident_evidence_select_authorized" on public.incident_evidence;
create policy "incident_evidence_select_authorized" on public.incident_evidence
  for select to authenticated using (
    public.is_superadmin()
    or (
      organization_id = public.current_org_id()
      and exists (select 1 from public.incidents i where i.id = incident_id)
    )
  );

drop policy if exists "evidence_insert" on public.incident_evidence;
drop policy if exists "incident_evidence_insert_authorized" on public.incident_evidence;
create policy "incident_evidence_insert_authorized" on public.incident_evidence
  for insert to authenticated with check (
    uploaded_by = auth.uid()
    and organization_id = public.current_org_id()
    and exists (
      select 1
      from public.incidents i
      where i.id = incident_id
        and (
          i.reported_by = auth.uid()
          or public.current_role()::text in ('admin', 'superadmin')
          or (public.current_role()::text = 'seguridad' and i.type = 'seguridad')
          or (public.current_role()::text = 'ti' and i.type = 'equipo')
        )
    )
  );

drop policy if exists "evidence_delete_admin" on public.incident_evidence;
drop policy if exists "incident_evidence_delete_admin" on public.incident_evidence;
create policy "incident_evidence_delete_admin" on public.incident_evidence
  for delete to authenticated using (
    public.is_superadmin()
    or (
      organization_id = public.current_org_id()
      and public.current_role()::text = 'admin'
    )
  );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'incident-evidence',
  'incident-evidence',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "evidence_objects_select" on storage.objects;
drop policy if exists "incident_evidence_objects_select" on storage.objects;
create policy "incident_evidence_objects_select" on storage.objects
  for select to authenticated using (
    bucket_id = 'incident-evidence'
    and exists (
      select 1
      from public.incidents i
      where i.id::text = (storage.foldername(name))[1]
    )
  );

drop policy if exists "evidence_objects_insert" on storage.objects;
drop policy if exists "incident_evidence_objects_insert" on storage.objects;
create policy "incident_evidence_objects_insert" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'incident-evidence'
    and exists (
      select 1
      from public.incidents i
      where i.id::text = (storage.foldername(name))[1]
        and i.organization_id = public.current_org_id()
        and (
          i.reported_by = auth.uid()
          or public.current_role()::text = 'admin'
          or (public.current_role()::text = 'seguridad' and i.type = 'seguridad')
          or (public.current_role()::text = 'ti' and i.type = 'equipo')
        )
    )
  );

drop policy if exists "evidence_objects_delete_admin" on storage.objects;
drop policy if exists "incident_evidence_objects_delete_admin" on storage.objects;
create policy "incident_evidence_objects_delete_admin" on storage.objects
  for delete to authenticated using (
    bucket_id = 'incident-evidence'
    and (
      public.is_superadmin()
      or (
        public.current_role()::text = 'admin'
        and exists (
          select 1
          from public.incidents i
          where i.id::text = (storage.foldername(name))[1]
            and i.organization_id = public.current_org_id()
        )
      )
    )
  );

-- A status or assignee change is append-only history and notifies the reporter.
alter table public.notifications
  add column if not exists dedupe_key text,
  add column if not exists related_maintenance_schedule_id uuid;

create unique index if not exists uq_notifications_dedupe_key
  on public.notifications (dedupe_key)
  where dedupe_key is not null;

create or replace function public.record_incident_status_history()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_changed boolean;
  v_note text;
  v_status_label text;
begin
  if tg_op = 'INSERT' then
    insert into public.incident_status_history (
      organization_id, incident_id, from_status, to_status,
      changed_by, assigned_to, note, created_at
    ) values (
      new.organization_id, new.id, null, new.status,
      coalesce(auth.uid(), new.reported_by), new.assigned_to,
      case when new.status = 'resuelto' then nullif(btrim(new.resolution_note), '') end,
      coalesce(new.created_at, now())
    );
    return new;
  end if;

  v_changed := new.status is distinct from old.status
    or new.assigned_to is distinct from old.assigned_to;
  if not v_changed then
    return new;
  end if;

  v_note := case
    when new.status is distinct from old.status and new.status = 'resuelto'
      then nullif(btrim(new.resolution_note), '')
    when new.assigned_to is distinct from old.assigned_to and new.assigned_to is not null
      then 'Responsable asignado: ' || new.assigned_to::text
    when new.assigned_to is distinct from old.assigned_to
      then 'Se retiró la asignación del responsable.'
    else null
  end;

  insert into public.incident_status_history (
    organization_id, incident_id, from_status, to_status,
    changed_by, assigned_to, note, created_at
  ) values (
    new.organization_id, new.id, old.status, new.status,
    auth.uid(), new.assigned_to, v_note, now()
  );

  if new.reported_by is not null and auth.uid() is distinct from new.reported_by then
    v_status_label := case new.status
      when 'reportado' then 'Reportado'
      when 'asignado' then 'Asignado'
      when 'en_atencion' then 'En atención'
      when 'resuelto' then 'Resuelto'
    end;

    insert into public.notifications (
      user_id, organization_id, related_incident_id, title, message, dedupe_key
    ) values (
      new.reported_by,
      new.organization_id,
      new.id,
      'Actualización de tu reporte',
      case
        when new.status is distinct from old.status
          then 'El reporte "' || new.title || '" cambió a ' || v_status_label || '.'
        else 'Se actualizó el responsable de tu reporte "' || new.title || '".'
      end,
      'incident:' || new.id::text || ':' || coalesce(new.updated_at, now())::text
    )
    on conflict (dedupe_key) where dedupe_key is not null do nothing;
  end if;

  return new;
end
$$;

drop trigger if exists trg_15_incident_status_history on public.incidents;
drop trigger if exists trg_log_incident_status on public.incidents;
create trigger trg_15_incident_status_history
  after insert or update on public.incidents
  for each row execute function public.record_incident_status_history();

create or replace view public.incidents_map
with (security_invoker = true) as
select
  i.id,
  i.code,
  i.type,
  i.category,
  i.title,
  i.priority,
  i.status,
  i.zone_id,
  i.created_at,
  st_y(i.location::geometry) as lat,
  st_x(i.location::geometry) as lng,
  i.location_accuracy_m,
  i.location_source,
  (
    select count(*)
    from public.incident_evidence e
    where e.incident_id = i.id
  ) as evidence_count
from public.incidents i
where i.location is not null;

-- Preventive maintenance schedules and immutable completion records.
create table if not exists public.maintenance_schedules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  equipment_id uuid not null references public.equipment(id) on delete restrict,
  department_id uuid references public.departments(id) on delete set null,
  assigned_to uuid not null references public.profiles(id) on delete restrict,
  frequency text not null check (frequency in ('weekly', 'monthly', 'quarterly', 'semiannual', 'annual')),
  start_date date not null,
  next_due_at date not null,
  is_active boolean not null default true,
  instructions text,
  created_by uuid not null default auth.uid() references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.maintenance_records (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  schedule_id uuid references public.maintenance_schedules(id) on delete set null,
  equipment_id uuid not null references public.equipment(id) on delete restrict,
  performed_by uuid not null references public.profiles(id) on delete restrict,
  performed_at timestamptz not null default now(),
  equipment_status public.equipment_status not null,
  activities text not null,
  observations text,
  recommendations text,
  next_due_at date,
  created_at timestamptz not null default now()
);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'notifications_maintenance_schedule_fkey'
      and conrelid = 'public.notifications'::regclass
  ) then
    alter table public.notifications
      add constraint notifications_maintenance_schedule_fkey
      foreign key (related_maintenance_schedule_id)
      references public.maintenance_schedules(id) on delete set null;
  end if;
end
$$;

create index if not exists idx_maintenance_schedules_org_due
  on public.maintenance_schedules (organization_id, next_due_at)
  where is_active;
create index if not exists idx_maintenance_schedules_assignee_due
  on public.maintenance_schedules (assigned_to, next_due_at)
  where is_active;
create index if not exists idx_maintenance_records_equipment
  on public.maintenance_records (organization_id, equipment_id, performed_at desc);
create index if not exists idx_maintenance_records_schedule
  on public.maintenance_records (schedule_id, performed_at desc);
create unique index if not exists uq_maintenance_active_equipment
  on public.maintenance_schedules (organization_id, equipment_id)
  where is_active;

create or replace function public.validate_maintenance_schedule()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_equipment_org uuid;
  v_department_org uuid;
  v_assignee_org uuid;
  v_assignee_role text;
begin
  if public.current_role()::text not in ('admin', 'ti') then
    raise exception 'Solo administración y TI pueden gestionar mantenimientos.';
  end if;
  if new.organization_id is distinct from public.current_org_id() then
    raise exception 'El mantenimiento debe pertenecer a tu universidad.';
  end if;
  if not public.license_is_active(new.organization_id) then
    raise exception 'La licencia no está activa; no se puede modificar el mantenimiento.';
  end if;

  select organization_id into v_equipment_org
  from public.equipment where id = new.equipment_id;
  if v_equipment_org is distinct from new.organization_id then
    raise exception 'El equipo no pertenece a la misma universidad.';
  end if;

  if new.department_id is not null then
    select organization_id into v_department_org
    from public.departments where id = new.department_id;
    if v_department_org is distinct from new.organization_id then
      raise exception 'El departamento no pertenece a la misma universidad.';
    end if;
  end if;

  select organization_id, role::text
    into v_assignee_org, v_assignee_role
  from public.profiles where id = new.assigned_to;
  if v_assignee_org is distinct from new.organization_id or v_assignee_role <> 'ti' then
    raise exception 'Asigna el mantenimiento a personal de TI de la misma universidad.';
  end if;

  new.updated_at := now();
  return new;
end
$$;

drop trigger if exists trg_validate_maintenance_schedule on public.maintenance_schedules;
create trigger trg_validate_maintenance_schedule
  before insert or update on public.maintenance_schedules
  for each row execute function public.validate_maintenance_schedule();

alter table public.maintenance_schedules enable row level security;
alter table public.maintenance_records enable row level security;

drop policy if exists "maintenance_schedules_select_org" on public.maintenance_schedules;
create policy "maintenance_schedules_select_org" on public.maintenance_schedules
  for select to authenticated using (
    public.is_superadmin()
    or (
      organization_id = public.current_org_id()
      and public.current_role()::text in ('admin', 'ti')
    )
  );
drop policy if exists "maintenance_schedules_insert_staff" on public.maintenance_schedules;
create policy "maintenance_schedules_insert_staff" on public.maintenance_schedules
  for insert to authenticated with check (
    organization_id = public.current_org_id()
    and public.current_role()::text in ('admin', 'ti')
    and public.license_is_active(organization_id)
  );
drop policy if exists "maintenance_schedules_update_staff" on public.maintenance_schedules;
create policy "maintenance_schedules_update_staff" on public.maintenance_schedules
  for update to authenticated using (
    organization_id = public.current_org_id()
    and public.current_role()::text in ('admin', 'ti')
    and public.license_is_active(organization_id)
  ) with check (
    organization_id = public.current_org_id()
    and public.current_role()::text in ('admin', 'ti')
    and public.license_is_active(organization_id)
  );

drop policy if exists "maintenance_records_select_org" on public.maintenance_records;
create policy "maintenance_records_select_org" on public.maintenance_records
  for select to authenticated using (
    public.is_superadmin()
    or (
      organization_id = public.current_org_id()
      and public.current_role()::text in ('admin', 'ti')
    )
  );

revoke insert, update, delete on public.maintenance_records from anon, authenticated;
grant select on public.maintenance_schedules, public.maintenance_records to authenticated;

create or replace function public.complete_maintenance_record(
  p_schedule_id uuid,
  p_equipment_status public.equipment_status,
  p_activities text,
  p_observations text default null,
  p_recommendations text default null,
  p_next_due_at date default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_schedule public.maintenance_schedules%rowtype;
  v_next_due date;
  v_record_id uuid;
begin
  if public.current_role()::text not in ('admin', 'ti') then
    raise exception 'Solo administración y TI pueden registrar revisiones.';
  end if;
  if coalesce(btrim(p_activities), '') = '' then
    raise exception 'Describe las actividades realizadas.';
  end if;

  select * into v_schedule
  from public.maintenance_schedules
  where id = p_schedule_id
    and organization_id = public.current_org_id()
    and is_active
  for update;
  if not found then
    raise exception 'No se encontró un programa activo en tu universidad.';
  end if;
  if not public.license_is_active(v_schedule.organization_id) then
    raise exception 'La licencia no está activa; no se puede registrar la revisión.';
  end if;

  v_next_due := coalesce(
    p_next_due_at,
    case v_schedule.frequency
      when 'weekly' then current_date + interval '7 days'
      when 'monthly' then (current_date + interval '1 month')::date
      when 'quarterly' then (current_date + interval '3 months')::date
      when 'semiannual' then (current_date + interval '6 months')::date
      when 'annual' then (current_date + interval '1 year')::date
    end
  );
  if v_next_due <= current_date then
    raise exception 'La siguiente revisión debe programarse en una fecha futura.';
  end if;

  insert into public.maintenance_records (
    organization_id, schedule_id, equipment_id, performed_by,
    equipment_status, activities, observations, recommendations, next_due_at
  ) values (
    v_schedule.organization_id, v_schedule.id, v_schedule.equipment_id, auth.uid(),
    p_equipment_status, btrim(p_activities), nullif(btrim(p_observations), ''),
    nullif(btrim(p_recommendations), ''), v_next_due
  )
  returning id into v_record_id;

  update public.maintenance_schedules
     set next_due_at = v_next_due
   where id = v_schedule.id;
  update public.equipment
     set status = p_equipment_status
   where id = v_schedule.equipment_id
     and organization_id = v_schedule.organization_id;

  return jsonb_build_object('recordId', v_record_id, 'nextDueAt', v_next_due);
end
$$;

revoke all on function public.complete_maintenance_record(
  uuid, public.equipment_status, text, text, text, date
) from public, anon;
grant execute on function public.complete_maintenance_record(
  uuid, public.equipment_status, text, text, text, date
) to authenticated;

create or replace function public.notify_maintenance_completion()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_schedule public.maintenance_schedules%rowtype;
  v_equipment_name text;
begin
  select * into v_schedule
  from public.maintenance_schedules where id = new.schedule_id;
  select name into v_equipment_name
  from public.equipment where id = new.equipment_id;

  insert into public.notifications (
    user_id, organization_id, title, message,
    related_maintenance_schedule_id, dedupe_key
  )
  select recipient_id, new.organization_id, 'Revisión de mantenimiento completada',
    'Se registró una revisión de ' || coalesce(v_equipment_name, 'un equipo') || '.',
    new.schedule_id, 'maintenance:completed:' || new.id::text || ':' || recipient_id::text
  from (
    select v_schedule.assigned_to as recipient_id
    union
    select v_schedule.created_by
  ) recipients
  where recipient_id is not null
  on conflict (dedupe_key) where dedupe_key is not null do nothing;

  return new;
end
$$;

drop trigger if exists trg_notify_maintenance_completion on public.maintenance_records;
create trigger trg_notify_maintenance_completion
  after insert on public.maintenance_records
  for each row execute function public.notify_maintenance_completion();

create or replace function public.generate_maintenance_reminders()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_inserted integer;
begin
  insert into public.notifications (
    user_id, organization_id, title, message,
    related_maintenance_schedule_id, dedupe_key
  )
  select
    s.assigned_to,
    s.organization_id,
    case
      when s.next_due_at < current_date then 'Mantenimiento vencido'
      when s.next_due_at = current_date then 'Mantenimiento programado para hoy'
      else 'Mantenimiento próximo'
    end,
    e.name || ' · ' ||
      case
        when s.next_due_at < current_date
          then 'revisión vencida desde hace ' || (current_date - s.next_due_at)::text || ' día(s).'
        when s.next_due_at = current_date then 'la revisión está programada para hoy.'
        else 'próxima revisión: ' || to_char(s.next_due_at, 'DD/MM/YYYY') || '.'
      end,
    s.id,
    'maintenance:' || s.id::text || ':' ||
      case
        when s.next_due_at < current_date then 'overdue:' || current_date::text
        when s.next_due_at = current_date then 'today:' || current_date::text
        else 'upcoming:' || s.next_due_at::text
      end
  from public.maintenance_schedules s
  join public.equipment e on e.id = s.equipment_id
  where s.is_active
    and s.next_due_at <= current_date + 7
    and public.license_is_active(s.organization_id)
  on conflict (dedupe_key) where dedupe_key is not null do nothing;

  get diagnostics v_inserted = row_count;
  return v_inserted;
end
$$;

revoke all on function public.generate_maintenance_reminders() from public, anon, authenticated;
grant execute on function public.generate_maintenance_reminders() to service_role;

-- Reuse the audit trigger installed by migration 003.
drop trigger if exists trg_maintenance_schedules_audit on public.maintenance_schedules;
create trigger trg_maintenance_schedules_audit
  after insert or update or delete on public.maintenance_schedules
  for each row execute function public.log_audit();

drop trigger if exists trg_maintenance_records_audit on public.maintenance_records;
create trigger trg_maintenance_records_audit
  after insert or update or delete on public.maintenance_records
  for each row execute function public.log_audit();

-- Realtime helps the maintenance calendar refresh after a change.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'maintenance_schedules'
    ) then
      alter publication supabase_realtime add table public.maintenance_schedules;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'maintenance_records'
    ) then
      alter publication supabase_realtime add table public.maintenance_records;
    end if;
  end if;
end
$$;
