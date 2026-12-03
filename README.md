# Centinela

Centinela es una plataforma multiuniversidad para reportar, verificar y dar seguimiento a incidencias de seguridad y de equipo. El panel web funciona por universidad, con roles, licencias, auditoría y un asistente de IA opcional.

## Arquitectura

- **Frontend:** Vue 3 + TypeScript + Vite + Pinia + Mapbox GL.
- **Datos y auth:** Supabase (PostgreSQL, PostGIS, Auth, Realtime, Storage y Edge Functions).
- **Capa de datos del frontend:** TypeScript en `backend/api`, `backend/types`, `backend/config` y `backend/utils`; se importa con el alias `@backend`. No es un servidor Node separado.
- **IA:** servicios Python/FastAPI en `backend/ai_service` y `ai-service/ai-python`, con Claude/Anthropic opcional, reglas de respaldo, scikit-learn y RPC de PostGIS.
- **Superadmin:** rol global (`profiles.organization_id = null`) que administra universidades, licencias, administradores y auditoría.

## Estructura

```text
backend/                 APIs TypeScript compartidas y servicio de IA
database/
  schema.sql             esquema base
  migrations/            001 a 005 (multiuniversidad, evidencia y mantenimiento)
frontend/                panel Vue 3
supabase/functions/      Edge Functions de alta y gestión de usuarios
```

## Requisitos

- Node.js 20+ y npm.
- Proyecto de Supabase con PostGIS.
- Python 3.12+ si se usará el servicio de IA.
- Clave de Anthropic opcional (`ANTHROPIC_API_KEY`) para resúmenes con Claude; sin clave se usan reglas deterministas.

## 1. Base de datos

En el SQL Editor de Supabase ejecuta, en este orden:

1. `database/schema.sql`
2. `database/migrations/001_fix_rls_recursion.sql`
3. `database/migrations/002_roles_rbac.sql`
4. `database/migrations/003_multi_tenant_licenses_audit.sql`
5. `database/migrations/004_incident_status_workflow.sql`
6. `database/migrations/005_evidence_maintenance_analytics.sql`

La migración 003 crea la universidad inicial UTP, asigna los datos existentes y habilita RLS por organización. La migración 004 cambia los estados a `reportado`, `asignado`, `en_atencion` y `resuelto`, y agrega el historial consultable por el reportante. La 005 añade evidencia privada en Storage, notificaciones asociadas a incidencias y mantenimiento preventivo. Revisa las migraciones antes de ejecutarlas en una base con cambios previos.

La 005 crea el bucket privado `incident-evidence` (JPEG, PNG o WebP; máximo 5 MB por imagen y cinco imágenes por incidencia). Para generar avisos de revisiones vencidas y próximas, habilita Supabase Cron y programa una ejecución diaria de `select public.generate_maintenance_reminders();`. La función deduplica los avisos; ejecútala con el rol de base de datos configurado para las tareas programadas, no desde el cliente.

### Primer superadmin

1. Crea el usuario desde **Supabase → Authentication**.
2. Asígnale el rol global:

```sql
update public.profiles
set role = 'superadmin', organization_id = null
where id = '<UUID_DEL_USUARIO>';
```

Este paso es manual y solo debe ejecutarlo el operador de la base de datos. No existe un formulario de registro público ni una Edge Function para promover a superadmin. Después, ese usuario puede registrar universidades, licencias y administradores desde `/superadmin`.

## Flujo y permisos

```text
Superadmin
  └─ universidad + licencia activa + administrador
       └─ administrador registra personal y usuarios de esa universidad
```

| Rol | Alcance |
| --- | --- |
| Superadmin | Todas las universidades; licencias, administradores, resultados y auditoría. |
| Admin | Su universidad; personal y usuarios con roles `seguridad`, `ti` o `usuario`. |
| Seguridad / TI | Incidencias de trabajo de su universidad según su rol. |
| Usuario | Sus reportes y su botón de pánico dentro de su universidad. |

Una universidad suspendida, o con licencia vencida o pendiente, queda en solo lectura para sus usuarios. Los registros siguen disponibles para consulta; el botón de pánico se mantiene accesible. Los cupos de usuarios y zonas se validan en la base de datos, no solo en los formularios.

## 2. Frontend

```bash
cd frontend
npm install
```

Copia `frontend/.env.example` a `frontend/.env` y completa:

```dotenv
VITE_SUPABASE_URL=https://TU-PROYECTO.supabase.co
VITE_SUPABASE_ANON_KEY=...
VITE_MAPBOX_TOKEN=pk...
VITE_AI_API_URL=http://127.0.0.1:8001
```

`VITE_AI_API_URL` es opcional: si está vacía, la interfaz oculta el asistente de IA. Restringe el token de Mapbox por dominio en su panel.

```bash
npm run dev
npm run typecheck
npm run build
```

## 3. Acceso cerrado y Edge Functions

Desactiva el registro público en **Supabase → Authentication → Settings → User Signups → Allow new users to sign up**. El acceso a Centinela es únicamente por login; las cuentas las crea el superadmin o, dentro de su universidad, el administrador. No hay `supabase/config.toml` en este repositorio; si se añade para Supabase local, configura `[auth]` con `enable_signup = false`.

Las cuentas se crean mediante `create-user` o el flujo transaccional compensado `create-organization` (universidad, licencia y administrador inicial). `reset-user-password`, `delete-user` y `list-admins` validan el rol y el alcance en el servidor. Las cuentas nuevas y las contraseñas restablecidas requieren un cambio de contraseña en el primer inicio de sesión.

El service role se usa exclusivamente dentro de Edge Functions o en el runner de pruebas de integración; nunca se configura como `VITE_*` ni se distribuye al navegador. Configura `CORS_ORIGINS` con los orígenes exactos de la aplicación (separados por coma); no uses `*`. En desarrollo agrega explícitamente el origen local.

Configura los secretos y despliega:

```bash
supabase secrets set SUPABASE_ANON_KEY=... SUPABASE_SERVICE_ROLE_KEY=... CORS_ORIGINS=https://tu-dominio.example
supabase functions deploy create-user
supabase functions deploy create-organization
supabase functions deploy reset-user-password
supabase functions deploy delete-user
supabase functions deploy list-admins
```

También se acepta `SUPABASE_SECRET_KEY` para proyectos con claves nuevas. Revisa `supabase/functions/.env.example`. No incluyas contraseñas en logs ni en archivos de configuración versionados.

### Renovar o suspender una licencia

En `/superadmin/licencias`, selecciona la universidad y crea una renovación con el nuevo rango de vigencia y los cupos actualizados. Para suspender temporalmente, usa **Suspender**; para restablecer el servicio, usa **Reactivar** y confirma que las fechas de vigencia cubran la fecha actual. La suspensión de la universidad desde `/superadmin/universidades` bloquea el servicio independientemente de la licencia.

## 4. Servicio de IA opcional

```bash
cd backend/ai_service
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
copy .env.example .env
python run.py
```

En Linux/macOS usa `source .venv/bin/activate` y `cp .env.example .env`.

Configura en `backend/ai_service/.env`:

- `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY`.
- `SUPABASE_JWT_SECRET` (HS256) o `SUPABASE_JWKS_URL` (claves asimétricas).
- `ANTHROPIC_API_KEY` (o `CLAUDE_API_KEY`), `CLAUDE_MODEL` y opcionalmente `CLAUDE_VISION_MODEL`.
- `CORS_ORIGINS` con la URL del frontend.

Endpoints: `POST /ai/suggest`, `/ai/duplicates`, `/ai/patterns`, `/ai/hotspots`, `/ai/cluster` y `/ai/image`, además de `GET /health`. Si Claude no está disponible, se usan reglas locales para clasificación; la IA nunca cierra ni modifica incidencias automáticamente.

Pruebas:

```bash
cd backend/ai_service
python -m pytest -q
```

## Seguridad

- RLS filtra todas las operaciones por `organization_id`; el frontend no decide la universidad.
- Los administradores solo gestionan su universidad. El rol `superadmin` se asigna manualmente en la base de datos.
- Licencias vencidas o suspendidas bloquean nuevas operaciones sin borrar el historial.
- El archivo `.env` de la raíz y los `.env` locales están fuera de Git. No compartas claves; rota cualquier secreto que se haya expuesto.
- En producción, publica el servicio de IA detrás de HTTPS y limita su CORS. No lo expongas directamente a Internet sin autenticación.

## Pruebas de aislamiento de Supabase

El conjunto `backend/tests/supabaseIsolation.test.ts` verifica aislamiento entre universidad A y B, asignación de universidad en inserts, permisos de RPC, límites de licencia, pánico con licencia vencida y actor de auditoría. Ejecútalo contra un proyecto o branch de pruebas desechable ya preparado con un superadmin, admin y usuario normal en cada universidad. El runner crea y elimina datos temporales, y cambia la licencia A durante los casos de solo lectura y cupos; no lo ejecutes contra producción.

Define estas variables únicamente en el entorno local de pruebas (nunca en `VITE_*`):

- `SUPABASE_TEST_URL`, `SUPABASE_TEST_ANON_KEY`, `SUPABASE_TEST_SERVICE_ROLE_KEY`
- `SUPABASE_TEST_ORG_A`, `SUPABASE_TEST_ORG_B`
- `SUPABASE_TEST_SUPERADMIN_EMAIL`, `SUPABASE_TEST_SUPERADMIN_PASSWORD`
- `SUPABASE_TEST_ADMIN_A_EMAIL`, `SUPABASE_TEST_ADMIN_A_PASSWORD`, `SUPABASE_TEST_ADMIN_B_EMAIL`, `SUPABASE_TEST_ADMIN_B_PASSWORD`
- `SUPABASE_TEST_USER_A_EMAIL`, `SUPABASE_TEST_USER_A_PASSWORD`, `SUPABASE_TEST_USER_B_EMAIL`, `SUPABASE_TEST_USER_B_PASSWORD`

```bash
cd backend
npm test
```

Sin esas variables, Node omite explícitamente la prueba de integración y ejecuta el resto de pruebas unitarias. Comprueba el resumen del runner para confirmar que la prueba de Supabase no quedó omitida antes de dar por validado el aislamiento.
