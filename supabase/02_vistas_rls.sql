-- =====================================================================
-- Vistas y seguridad (RLS)
-- =====================================================================

create or replace function public.rango_edad(e integer) returns text
language sql immutable set search_path = '' as $$
  select case when e is null then 'Sin dato'
              when e < 18 then 'Menor de 18'
              when e < 30 then '18 a 29'
              when e < 50 then '30 a 49'
              when e < 70 then '50 a 69'
              else '70 años en adelante' end
$$;

-- Vista principal del dashboard: personas activas con totales de participación
create or replace view public.v_persona with (security_invoker = true) as
with ac as (
  select a.persona_id, count(*)::int n
  from public.asistencia_curso a join public.curso c on c.id = a.curso_id and c.eliminado_en is null
  group by a.persona_id
), ar as (
  select a.persona_id, count(*)::int n
  from public.asistencia_reset a join public.reset r on r.id = a.reset_id and r.eliminado_en is null
  group by a.persona_id
), base as (
  select p.*,
         coalesce(extract(year from age(p.fecha_nacimiento))::int, p.edad_registrada::int) as edad
  from public.persona p
  where p.eliminado_en is null
)
select b.id, b.nombres, b.apellidos, b.tipo_documento, b.numero_documento, b.telefono, b.correo,
       b.fecha_nacimiento, b.edad_registrada, b.edad, public.rango_edad(b.edad) as rango_edad,
       b.sexo_id, s.nombre as sexo,
       b.estado_civil_id, coalesce(ec.nombre, 'Sin dato') as estado_civil,
       b.distrito_id, coalesce(d.nombre, 'Sin dato') as distrito,
       b.ocupacion_id, coalesce(o.nombre, 'Sin dato') as ocupacion, b.ocupacion_original,
       b.lider_id, b.red_estado, b.red_codigo_original,
       case b.red_estado when 'asignada' then l.codigo when 'sin_red' then '[No tiene]' else 'Por revisar' end as red,
       r.letra as red_letra, l.genero as red_genero, l.nombre as lider_nombre,
       b.origen, b.observaciones,
       coalesce(h.cursos, 0) as cursos_historico, coalesce(ac.n, 0) as cursos_registrados,
       coalesce(h.cursos, 0) + coalesce(ac.n, 0) as cursos_total,
       coalesce(h.resets, 0) as resets_historico, coalesce(ar.n, 0) as resets_registrados,
       coalesce(h.resets, 0) + coalesce(ar.n, 0) as resets_total,
       b.creado_en, b.actualizado_en
from base b
join public.sexo s on s.id = b.sexo_id
left join public.estado_civil ec on ec.id = b.estado_civil_id
left join public.distrito d on d.id = b.distrito_id
left join public.ocupacion o on o.id = b.ocupacion_id
left join public.lider l on l.id = b.lider_id
left join public.red r on r.id = l.red_id
left join public.participacion_historica h on h.persona_id = b.id
left join ac on ac.persona_id = b.id
left join ar on ar.persona_id = b.id;

create or replace view public.v_lider with (security_invoker = true) as
select l.id, l.codigo, l.red_id, r.letra as red_letra, r.nombre as red_nombre, l.genero,
       case l.genero when 1 then 'Hombres' else 'Mujeres' end as genero_nombre,
       l.codigo_lider, l.nombre, l.telefono, l.persona_id, l.activo,
       (select count(*) from public.persona p where p.lider_id = l.id and p.eliminado_en is null)::int as personas
from public.lider l join public.red r on r.id = l.red_id
where l.eliminado_en is null;

create or replace view public.v_curso with (security_invoker = true) as
select c.id, c.nombre, c.descripcion, c.fecha_inicio, c.fecha_fin,
       (select count(*) from public.asistencia_curso a join public.persona p on p.id = a.persona_id and p.eliminado_en is null
         where a.curso_id = c.id)::int as asistentes
from public.curso c where c.eliminado_en is null;

create or replace view public.v_reset with (security_invoker = true) as
select x.id, x.nombre, x.fecha, x.lugar, x.descripcion,
       (select count(*) from public.asistencia_reset a join public.persona p on p.id = a.persona_id and p.eliminado_en is null
         where a.reset_id = x.id)::int as asistentes
from public.reset x where x.eliminado_en is null;

-- ---------- Permisos ----------
revoke all on all tables in schema public from anon;
revoke all on all functions in schema public from anon, public;
grant execute on function public.rol_actual(), public.puede_ver(), public.puede_editar(), public.es_admin(),
  public.rango_edad(integer) to authenticated;
grant select on public.v_persona, public.v_lider, public.v_curso, public.v_reset to authenticated;

alter table public.perfil enable row level security;
alter table public.sexo enable row level security;
alter table public.estado_civil enable row level security;
alter table public.distrito enable row level security;
alter table public.ocupacion enable row level security;
alter table public.red enable row level security;
alter table public.lider enable row level security;
alter table public.persona enable row level security;
alter table public.curso enable row level security;
alter table public.reset enable row level security;
alter table public.asistencia_curso enable row level security;
alter table public.asistencia_reset enable row level security;
alter table public.participacion_historica enable row level security;

-- Perfil
create policy perfil_select on public.perfil for select to authenticated
  using (user_id = (select auth.uid()) or (select public.es_admin()));
create policy perfil_update on public.perfil for update to authenticated
  using (user_id = (select auth.uid()) or (select public.es_admin()))
  with check (user_id = (select auth.uid()) or (select public.es_admin()));
create policy perfil_delete on public.perfil for delete to authenticated
  using ((select public.es_admin()));

-- Catálogos, redes, líderes, personas, cursos, resets: ver = lector+, crear/editar = editor+, borrar = admin
do $$
declare t text;
begin
  foreach t in array array['sexo','estado_civil','distrito','ocupacion','red','lider','persona','curso','reset'] loop
    execute format('create policy %1$s_select on public.%1$I for select to authenticated using ((select public.puede_ver()))', t);
    execute format('create policy %1$s_insert on public.%1$I for insert to authenticated with check ((select public.puede_editar()))', t);
    execute format('create policy %1$s_update on public.%1$I for update to authenticated using ((select public.puede_editar())) with check ((select public.puede_editar()))', t);
    execute format('create policy %1$s_delete on public.%1$I for delete to authenticated using ((select public.es_admin()))', t);
  end loop;
  -- Asistencias e histórico: editor+ puede quitar filas (no tienen papelera)
  foreach t in array array['asistencia_curso','asistencia_reset','participacion_historica'] loop
    execute format('create policy %1$s_select on public.%1$I for select to authenticated using ((select public.puede_ver()))', t);
    execute format('create policy %1$s_insert on public.%1$I for insert to authenticated with check ((select public.puede_editar()))', t);
    execute format('create policy %1$s_update on public.%1$I for update to authenticated using ((select public.puede_editar())) with check ((select public.puede_editar()))', t);
    execute format('create policy %1$s_delete on public.%1$I for delete to authenticated using ((select public.puede_editar()))', t);
  end loop;
end $$;

-- Índices para FKs de auditoría frecuentes
create index lider_red_idx on public.lider (red_id);
create index lider_persona_idx on public.lider (persona_id);

-- Las funciones de triggers no deben poder llamarse vía API
revoke execute on function public.tg_nuevo_usuario(), public.tg_perfil_control(), public.tg_auditoria(), public.tg_lider_codigo(), public.tg_persona_red(), public.tg_asistencia_valida(), public.tg_borrado_definitivo() from authenticated, anon, public;
alter default privileges in schema public revoke execute on functions from anon;
