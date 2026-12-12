# Dashboard de participación

Aplicación web estática (HTML + JavaScript) que muestra el dashboard de participación en cursos y Resets y permite **agregar, modificar y eliminar** la información, con los datos guardados en una base **PostgreSQL en Supabase**.

> Los datos de las personas **no** están en este repositorio: viven únicamente en la base de datos y solo se pueden leer después de iniciar sesión con un rol autorizado.

## Funcionalidades

| Módulo | Qué permite |
|---|---|
| **Dashboard** | Indicadores, tablas por segmento, gráficos y exportación CSV, con filtros por sexo, edad, estado civil, distrito, ocupación, red, género de red, líder y participación. |
| **Personas** | Búsqueda, alta, edición y envío a la papelera. Registrar asistencias a cursos y Resets y ajustar el histórico. |
| **Cursos / Resets** | Alta, edición, papelera y gestión de asistentes. |
| **Redes y líderes** | Alta y edición de redes y líderes. El código (ej. `C21`) se arma solo. Corrección de personas con red «por revisar». |
| **Catálogos** | Ocupaciones, distritos, estados civiles y sexo. Fusión de ocupaciones duplicadas. |
| **Papelera** | Restaurar registros eliminados. Borrado definitivo solo para administradores. |
| **Usuarios** | Asignar roles y activar o desactivar cuentas (solo administradores). |

## Modelo de datos

```
red 1───* lider 1───* persona *───1 sexo
                         │   *───1 estado_civil
                         │   *───1 distrito
                         │   *───1 ocupacion
                         │
                         ├──1 participacion_historica   (conteos de la carga inicial)
                         ├──* asistencia_curso *───1 curso
                         └──* asistencia_reset *───1 reset
auth.users 1───1 perfil  (rol: admin / editor / lector / pendiente)
```

- **Código de red**: letra de la red + `1` (red de hombres) o `2` (red de mujeres) + código del líder. Ej.: `C21` = red C, mujeres, líder `1`.
- **Totales de participación** = histórico de la carga inicial + asistencias registradas en el sistema (vista `v_persona`).
- **Edad**: se calcula desde la fecha de nacimiento. Para registros de la carga inicial sin fecha se usa la edad registrada.

## Controles

- **Seguridad**: Row Level Security en todas las tablas. Sin sesión no se ve nada. Las cuentas nuevas quedan «pendientes» hasta que un administrador les asigne un rol, y siempre debe quedar al menos un administrador activo.
- **Roles**: *lector* consulta. *Editor* crea, edita y envía a la papelera. *Admin* además borra definitivamente, elimina valores de catálogo y gestiona usuarios.
- **Validaciones** en la base de datos y en el formulario:
  - DNI de 8 dígitos, documento único, formato de correo y de teléfono.
  - Fecha de nacimiento entre 1900 y hoy.
  - Nombres y apellidos obligatorios en registros nuevos.
  - Fechas de cursos coherentes y asistencias sin duplicar.
- **Integridad**:
  - No se puede borrar un catálogo, red o líder en uso.
  - No se puede enviar a la papelera un líder con personas activas.
  - No se registran asistencias de personas o eventos que estén en la papelera.
  - El borrado definitivo solo es posible desde la papelera.
- **Auditoría ligera**: cada registro guarda quién y cuándo lo creó, lo modificó y lo eliminó.

## Despliegue

1. **Base de datos**: ejecutar `supabase/01_esquema.sql` y `supabase/02_vistas_rls.sql` en un proyecto de Supabase. En el primero, reemplazar el correo de la primera administradora.
2. **Configuración**: en `js/config.js`, poner la URL del proyecto y su clave publicable.
3. **Render**: crear un *Static Site* desde este repositorio, con *Publish directory* `.` y sin comando de build (o usar `render.yaml`).
4. **Autenticación**: en Supabase → *Authentication → URL Configuration*, poner como *Site URL* la URL de Render y agregarla en *Redirect URLs*, para que funcionen los enlaces de confirmación y de recuperación de contraseña.
