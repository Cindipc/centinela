# Edge Functions

## Funciones y autenticación

El frontend invoca estas funciones por el nombre exacto de su carpeta:

- `create-user`
- `create-organization`
- `list-admins`
- `reset-user-password`
- `delete-user`

Todas tienen `verify_jwt = true` en `supabase/config.toml`. El frontend usa
`supabase.functions.invoke`, que envía la sesión vigente; la función valida el
JWT y consulta el rol del perfil antes de utilizar privilegios de servidor.
La clave de servicio nunca debe ponerse en variables `VITE_*`.

Las funciones aceptan `ALLOWED_ORIGIN`, con uno o varios orígenes separados por
comas, por ejemplo `https://centinela.mi-dominio.edu`. En Supabase local, si
esta variable no está definida, se permite `*` solo para desarrollo. En
producción define el origen explícitamente. `CORS_ORIGINS` se conserva como
compatibilidad temporal, pero se recomienda migrar a `ALLOWED_ORIGIN`.

`SUPABASE_URL`, `SUPABASE_ANON_KEY` y `SUPABASE_SERVICE_ROLE_KEY` son variables
proporcionadas por Supabase. No intentes crearlas como secretos con prefijo
`SUPABASE_`. La función también reconoce `SUPABASE_SECRET_KEY` para proyectos
que usen el formato nuevo de claves secretas.

## Servir localmente

Prepara `supabase/.env.local` con valores locales de prueba y no lo subas al
repositorio. Luego ejecuta desde la raíz:

```sh
supabase start
supabase functions serve --env-file ./supabase/.env.local
```

Para crear un usuario desde el frontend local, agrega
`http://localhost:5173` a `ALLOWED_ORIGIN` en ese archivo.

## Probar CORS

Con la función local sirviendo, prueba el preflight:

```sh
curl -i -X OPTIONS http://127.0.0.1:54321/functions/v1/create-user \
  -H "Origin: http://localhost:5173" \
  -H "Access-Control-Request-Method: POST"
```

Debe responder `200` e incluir `Access-Control-Allow-Origin`,
`Access-Control-Allow-Headers` y `Access-Control-Allow-Methods`. Para el
proyecto remoto, sustituye la URL por
`https://<project-ref>.supabase.co/functions/v1/create-user`.

## Desplegar

Confirma primero que el proyecto destino coincide con el valor `VITE_SUPABASE_URL`
usado por el frontend. El archivo local actual apunta al ref
`kvkkwdvymldnryiawibb`; úsalo solo si ese es el proyecto correcto:

```sh
supabase login
supabase link --project-ref kvkkwdvymldnryiawibb
supabase secrets set ALLOWED_ORIGIN=https://mi-dominio
supabase functions deploy create-user
supabase functions deploy create-organization
supabase functions deploy list-admins
supabase functions deploy reset-user-password
supabase functions deploy delete-user
```

Si hay más de un origen, configura `ALLOWED_ORIGIN` como lista separada por
comas. Incluye `http://localhost:5173` solo si realmente se necesita acceder al
proyecto remoto desde desarrollo local. `supabase secrets set` no es necesario
para las variables `SUPABASE_*` inyectadas por Supabase.

Si la CLI está disponible, se puede comprobar el despliegue con:

```sh
supabase functions list
```

En Supabase Dashboard, abre **Edge Functions**, selecciona la función y revisa
**Logs** para errores de arranque o ejecución. No compartas logs que contengan
tokens o credenciales.

## Prueba manual de alta

1. Inicia sesión como administrador y crea una cuenta de prueba con rol
   `seguridad`, `ti` o `usuario`.
2. Confirma que el perfil aparece en `public.profiles` con la universidad y el
   rol correctos. Intenta crear un `admin`: la función debe responder `403`.
3. Inicia sesión como superadmin, crea un administrador para una universidad
   activa y confirma el perfil y el registro en `public.audit_logs`.
4. Prueba un usuario sin rol permitido y un correo duplicado: deben responder
   `403` y `409`, respectivamente.

No uses contraseñas reales en estas pruebas.

## Pruebas automatizadas

Desde `backend/`:

```sh
npm test
npm run typecheck
```

Las pruebas validan el preflight, los encabezados CORS en respuestas de error y
las reglas del rol que invoca `create-user`.
