-- =====================================================================
-- Dashboard de participación · Esquema relacional
-- =====================================================================

-- ---------- Perfiles de usuario y roles ----------
create table public.perfil (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  correo      text not null,
  nombre      text,
  rol         text not null default 'pendiente'
              check (rol in ('admin','editor','lector','pendiente')),
  activo      boolean not null default true,
  creado_en   timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
comment on table public.perfil is 'Usuarios de la app y su rol. Nuevos registros quedan en "pendiente" hasta que un admin los apruebe.';

-- Funciones de autorización (security definer para evitar recursión en RLS)
create or replace function public.rol_actual() returns text
language sql stable security definer set search_path = '' as $$
  select p.rol from public.perfil p where p.user_id = auth.uid() and p.activo
$$;
create or replace function public.puede_ver() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.rol_actual() in ('admin','editor','lector'), false)
$$;
create or replace function public.puede_editar() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.rol_actual() in ('admin','editor'), false)
$$;
create or replace function public.es_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.rol_actual() = 'admin', false)
$$;

-- Alta automática del perfil al registrarse
create or replace function public.tg_nuevo_usuario() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.perfil (user_id, correo, nombre, rol)
  values (new.id, lower(new.email),
          coalesce(new.raw_user_meta_data->>'nombre', split_part(new.email,'@',1)),
          case when lower(new.email) = 'CORREO_ADMIN@ejemplo.com' /* reemplazar por el correo de la primera administradora */ then 'admin' else 'pendiente' end);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.tg_nuevo_usuario();

-- Proteger perfiles: solo admin cambia roles y nunca se queda el sistema sin admin
create or replace function public.tg_perfil_control() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if (new.rol is distinct from old.rol or new.activo is distinct from old.activo
        or new.correo is distinct from old.correo or new.user_id is distinct from old.user_id)
       and not public.es_admin() and current_user not in ('postgres','service_role','supabase_admin') then
      raise exception 'Solo un administrador puede cambiar roles o estado de usuarios';
    end if;
    new.actualizado_en := now();
  end if;
  if (tg_op = 'DELETE' and old.rol = 'admin' and old.activo)
     or (tg_op = 'UPDATE' and old.rol = 'admin' and old.activo and (new.rol <> 'admin' or not new.activo)) then
    if (select count(*) from public.perfil where rol = 'admin' and activo and user_id <> old.user_id) = 0 then
      raise exception 'Debe existir al menos un administrador activo';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger perfil_control before update or delete on public.perfil
  for each row execute function public.tg_perfil_control();

-- ---------- Auditoría ligera (quién y cuándo) ----------
create or replace function public.tg_auditoria() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.creado_en := now(); new.creado_por := auth.uid();
  else
    new.creado_en := old.creado_en; new.creado_por := old.creado_por;
  end if;
  new.actualizado_en := now(); new.actualizado_por := auth.uid();
  -- borrado lógico: registra quién elimina / limpia al restaurar
  if new.eliminado_en is not null and (tg_op = 'INSERT' or old.eliminado_en is null) then
    new.eliminado_en := now(); new.eliminado_por := auth.uid();
  elsif new.eliminado_en is null then
    new.eliminado_por := null;
  end if;
  return new;
end $$;

-- ---------- Catálogos ----------
create table public.sexo (
  id smallint generated always as identity primary key,
  nombre text not null unique check (btrim(nombre) <> '')
);
create table public.estado_civil (
  id smallint generated always as identity primary key,
  nombre text not null unique check (btrim(nombre) <> ''),
  orden smallint not null default 99
);
create table public.distrito (
  id smallint generated always as identity primary key,
  nombre text not null unique check (btrim(nombre) <> ''),
  provincia text not null default 'LIMA'
);
create table public.ocupacion (
  id integer generated always as identity primary key,
  nombre text not null check (btrim(nombre) <> '')
);
create unique index ocupacion_nombre_uq on public.ocupacion (lower(nombre));

-- ---------- Redes y líderes ----------
create table public.red (
  id smallint generated always as identity primary key,
  letra char(1) not null unique check (letra ~ '^[A-Z]$'),
  nombre text not null,
  descripcion text
);
comment on table public.red is 'Red (primera letra del código: A, B, C, D…)';

create table public.lider (
  id integer generated always as identity primary key,
  red_id smallint not null references public.red(id) on update cascade on delete restrict,
  genero smallint not null check (genero in (1,2)),
  codigo_lider varchar(4) not null check (codigo_lider ~ '^[A-Z0-9]{1,4}$'),
  codigo varchar(8) not null unique,           -- código completo, p. ej. C21
  nombre text,
  telefono text,
  persona_id bigint,                            -- opcional: el líder como persona registrada
  activo boolean not null default true,
  creado_en timestamptz not null default now(), creado_por uuid,
  actualizado_en timestamptz not null default now(), actualizado_por uuid,
  eliminado_en timestamptz, eliminado_por uuid,
  unique (red_id, genero, codigo_lider)
);
comment on column public.lider.genero is '1 = red de hombres, 2 = red de mujeres';

-- El código completo se arma solo: letra de la red + género + código de líder
create or replace function public.tg_lider_codigo() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.codigo_lider := upper(btrim(new.codigo_lider));
  new.codigo := (select r.letra from public.red r where r.id = new.red_id) || new.genero::text || new.codigo_lider;
  if new.eliminado_en is not null and (tg_op = 'INSERT' or old.eliminado_en is null)
     and exists (select 1 from public.persona p where p.lider_id = new.id and p.eliminado_en is null) then
    raise exception 'No se puede eliminar el líder %: tiene personas activas asignadas', new.codigo;
  end if;
  return new;
end $$;

-- ---------- Personas ----------
create table public.persona (
  id bigint generated always as identity primary key,
  nombres text,
  apellidos text,
  tipo_documento text check (tipo_documento in ('DNI','CE','PASAPORTE','OTRO')),
  numero_documento varchar(15),
  telefono varchar(20),
  correo text,
  fecha_nacimiento date,
  edad_registrada smallint check (edad_registrada between 0 and 120),
  sexo_id smallint not null references public.sexo(id) on delete restrict,
  estado_civil_id smallint references public.estado_civil(id) on delete restrict,
  distrito_id smallint references public.distrito(id) on delete restrict,
  ocupacion_id integer references public.ocupacion(id) on delete restrict,
  ocupacion_original text,
  lider_id integer references public.lider(id) on delete restrict,
  red_estado text not null default 'sin_red' check (red_estado in ('asignada','sin_red','por_revisar')),
  red_codigo_original text,
  origen text not null default 'manual' check (origen in ('carga_inicial','manual')),
  observaciones text,
  creado_en timestamptz not null default now(), creado_por uuid,
  actualizado_en timestamptz not null default now(), actualizado_por uuid,
  eliminado_en timestamptz, eliminado_por uuid,
  constraint persona_red_coherente check ((red_estado = 'asignada') = (lider_id is not null)),
  constraint persona_doc_completo check ((tipo_documento is null) = (numero_documento is null)),
  constraint persona_dni_formato check (tipo_documento is distinct from 'DNI' or numero_documento ~ '^[0-9]{8}$'),
  constraint persona_doc_formato check (numero_documento is null or numero_documento ~ '^[A-Za-z0-9]{6,15}$'),
  constraint persona_correo_formato check (correo is null or correo ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  constraint persona_telefono_formato check (telefono is null or telefono ~ '^\+?[0-9 ]{6,20}$'),
  constraint persona_fnac_valida check (fecha_nacimiento is null or fecha_nacimiento between date '1900-01-01' and current_date),
  constraint persona_nombre_manual check (origen = 'carga_inicial' or (btrim(coalesce(nombres,'')) <> '' and btrim(coalesce(apellidos,'')) <> '')),
  constraint persona_edad_manual check (origen = 'carga_inicial' or fecha_nacimiento is not null or edad_registrada is not null)
);
comment on column public.persona.edad_registrada is 'Edad tomada de la carga inicial (cuando no hay fecha de nacimiento)';
comment on column public.persona.red_codigo_original is 'Código de red tal como venía en la fuente';
create unique index persona_documento_uq on public.persona (tipo_documento, upper(numero_documento))
  where numero_documento is not null;
create index persona_lider_idx on public.persona (lider_id);
create index persona_distrito_idx on public.persona (distrito_id);
create index persona_ocupacion_idx on public.persona (ocupacion_id);
create index persona_activos_idx on public.persona (id) where eliminado_en is null;

alter table public.lider add constraint lider_persona_fk
  foreign key (persona_id) references public.persona(id) on delete set null;

-- ---------- Cursos y Resets ----------
create table public.curso (
  id integer generated always as identity primary key,
  nombre text not null check (btrim(nombre) <> ''),
  descripcion text,
  fecha_inicio date,
  fecha_fin date,
  creado_en timestamptz not null default now(), creado_por uuid,
  actualizado_en timestamptz not null default now(), actualizado_por uuid,
  eliminado_en timestamptz, eliminado_por uuid,
  check (fecha_fin is null or fecha_inicio is null or fecha_fin >= fecha_inicio)
);
create unique index curso_uq on public.curso (lower(nombre), coalesce(fecha_inicio, date '1900-01-01')) where eliminado_en is null;

create table public.reset (
  id integer generated always as identity primary key,
  nombre text not null check (btrim(nombre) <> ''),
  fecha date not null,
  lugar text,
  descripcion text,
  creado_en timestamptz not null default now(), creado_por uuid,
  actualizado_en timestamptz not null default now(), actualizado_por uuid,
  eliminado_en timestamptz, eliminado_por uuid
);
create unique index reset_uq on public.reset (lower(nombre), fecha) where eliminado_en is null;

create table public.asistencia_curso (
  id bigint generated always as identity primary key,
  persona_id bigint not null references public.persona(id) on delete cascade,
  curso_id integer not null references public.curso(id) on delete cascade,
  fecha_asistencia date not null default current_date check (fecha_asistencia <= current_date + 1),
  completado boolean not null default true,
  creado_en timestamptz not null default now(), creado_por uuid default auth.uid(),
  unique (persona_id, curso_id)
);
create index asistencia_curso_curso_idx on public.asistencia_curso (curso_id);

create table public.asistencia_reset (
  id bigint generated always as identity primary key,
  persona_id bigint not null references public.persona(id) on delete cascade,
  reset_id integer not null references public.reset(id) on delete cascade,
  fecha_asistencia date not null default current_date check (fecha_asistencia <= current_date + 1),
  creado_en timestamptz not null default now(), creado_por uuid default auth.uid(),
  unique (persona_id, reset_id)
);
create index asistencia_reset_reset_idx on public.asistencia_reset (reset_id);

-- Conteos históricos (antes de registrar asistencias detalladas)
create table public.participacion_historica (
  persona_id bigint primary key references public.persona(id) on delete cascade,
  cursos integer not null default 0 check (cursos >= 0),
  resets integer not null default 0 check (resets >= 0),
  fecha_corte date not null default current_date,
  fuente text not null default 'Carga inicial dashboard',
  actualizado_en timestamptz not null default now(), actualizado_por uuid default auth.uid()
);

-- ---------- Triggers ----------
create trigger lider_codigo before insert or update on public.lider for each row execute function public.tg_lider_codigo();
create trigger lider_aud   before insert or update on public.lider   for each row execute function public.tg_auditoria();
create trigger persona_aud before insert or update on public.persona for each row execute function public.tg_auditoria();
create trigger curso_aud   before insert or update on public.curso   for each row execute function public.tg_auditoria();
create trigger reset_aud   before insert or update on public.reset   for each row execute function public.tg_auditoria();

-- Coherencia de red: si se asigna líder → 'asignada'; si se quita y estaba asignada → 'sin_red'
create or replace function public.tg_persona_red() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.lider_id is not null then new.red_estado := 'asignada';
  elsif new.red_estado = 'asignada' then new.red_estado := 'sin_red';
  end if;
  if new.correo is not null then new.correo := lower(btrim(new.correo)); end if;
  if new.numero_documento is not null then new.numero_documento := upper(btrim(new.numero_documento)); end if;
  return new;
end $$;
create trigger persona_red before insert or update on public.persona for each row execute function public.tg_persona_red();

-- No registrar asistencias de registros eliminados
create or replace function public.tg_asistencia_valida() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.persona where id = new.persona_id and eliminado_en is not null) then
    raise exception 'La persona está en la papelera';
  end if;
  if tg_table_name = 'asistencia_curso' and exists (select 1 from public.curso where id = (to_jsonb(new)->>'curso_id')::int and eliminado_en is not null) then
    raise exception 'El curso está en la papelera';
  end if;
  if tg_table_name = 'asistencia_reset' and exists (select 1 from public.reset where id = (to_jsonb(new)->>'reset_id')::int and eliminado_en is not null) then
    raise exception 'El Reset está en la papelera';
  end if;
  return new;
end $$;
create trigger asis_curso_valida before insert or update on public.asistencia_curso for each row execute function public.tg_asistencia_valida();
create trigger asis_reset_valida before insert or update on public.asistencia_reset for each row execute function public.tg_asistencia_valida();

-- Borrado definitivo solo desde la papelera
create or replace function public.tg_borrado_definitivo() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.eliminado_en is null then
    raise exception 'Primero envíe el registro a la papelera';
  end if;
  return old;
end $$;
create trigger persona_del before delete on public.persona for each row execute function public.tg_borrado_definitivo();
create trigger curso_del   before delete on public.curso   for each row execute function public.tg_borrado_definitivo();
create trigger reset_del   before delete on public.reset   for each row execute function public.tg_borrado_definitivo();
create trigger lider_del   before delete on public.lider   for each row execute function public.tg_borrado_definitivo();
