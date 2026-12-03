import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.116.0'
import {
  authorize,
  json,
  licenseUsage,
  logUnexpectedError,
  readJson,
  serve,
  text,
} from '../_shared/http.ts'
import { authorizeUserCreationRole } from '../_shared/edgeRules.ts'

const PROFILE_SELECT =
  'id, full_name, role, department_id, zone_id, phone, organization_id, organizations(name)'

async function rollbackAuthUser(
  admin: SupabaseClient,
  userId: string
): Promise<boolean> {
  try {
    const { error } = await admin.auth.admin.deleteUser(userId)
    if (!error) return true
    logUnexpectedError('create-user rollback', error)
  } catch (cause) {
    logUnexpectedError('create-user rollback', cause)
  }
  return false
}

serve('create-user', async (req) => {
  if (req.method !== 'POST') return json(req, { error: 'Método no permitido.' }, 405)

  const authorization = await authorize(req)
  if (!authorization.ok) return authorization.response
  const { caller, admin } = authorization
  const body = await readJson(req)
  if (!body) return json(req, { error: 'El cuerpo JSON no es válido.' }, 400)

  const roleDecision = authorizeUserCreationRole(caller.role, body.role)
  if (!roleDecision.allowed) {
    return json(req, { error: roleDecision.message }, roleDecision.status)
  }

  const fullName = text(body.fullName)
  const email = text(body.email).toLowerCase()
  const password = typeof body.password === 'string' ? body.password : ''
  const requestedRole = roleDecision.role
  if (!fullName) return json(req, { error: 'El nombre completo es obligatorio.' }, 400)
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json(req, { error: 'El correo electrónico no es válido.' }, 400)
  }
  if (password.length < 8) {
    return json(req, { error: 'La contraseña temporal debe tener al menos 8 caracteres.' }, 400)
  }
  const organizationId =
    caller.role === 'admin' ? caller.organizationId : text(body.organizationId) || null
  if (!organizationId) {
    return json(req, { error: 'Selecciona la universidad destino.' }, 400)
  }

  const { data: organization, error: organizationError } = await admin
    .from('organizations')
    .select('id, status')
    .eq('id', organizationId)
    .maybeSingle()
  if (organizationError) {
    return json(req, { error: `No se pudo validar la universidad: ${organizationError.message}` }, 500)
  }
  if (!organization) return json(req, { error: 'La universidad destino no existe.' }, 404)
  if (organization.status !== 'activa') {
    return json(req, { error: 'La universidad está suspendida.' }, 409)
  }

  const usageResult = await licenseUsage(req, admin, organizationId)
  if (!usageResult.ok) return usageResult.response
  const usage = usageResult.usage
  if (usage.status !== 'activa') {
    return json(req, { error: 'La licencia de la universidad no está activa.' }, 409)
  }
  if (Number(usage.user_count ?? 0) >= Number(usage.max_users ?? 0)) {
    return json(req, { error: 'Se alcanzó el límite de usuarios de la licencia.' }, 409)
  }

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: { organization_id: organizationId },
    user_metadata: {
      full_name: fullName,
      phone: body.phone ?? null,
      must_change_password: true,
    },
  })
  if (createError || !created.user) {
    const duplicate = /already been registered|already exists/i.test(createError?.message ?? '')
    return json(
      req,
      { error: duplicate ? 'Ese correo ya está registrado.' : `No se pudo crear el usuario: ${createError?.message}` },
      duplicate ? 409 : 400
    )
  }

  let profile: Record<string, unknown>
  const updateProfile = () =>
    admin
      .from('profiles')
      .update({
        full_name: fullName,
        role: requestedRole,
        organization_id: organizationId,
        department_id: text(body.departmentId) || null,
        zone_id: text(body.zoneId) || null,
        phone: text(body.phone) || null,
      })
      .eq('id', created.user.id)
      .select(PROFILE_SELECT)
      .single()
  let profileResult: Awaited<ReturnType<typeof updateProfile>>
  try {
    profileResult = await updateProfile()
  } catch (cause) {
    logUnexpectedError('create-user profile update', cause)
    const rollbackSucceeded = await rollbackAuthUser(admin, created.user.id)
    const rollbackDetail = !rollbackSucceeded
      ? ' No se pudo revertir la cuenta de Auth; contacta al proveedor.'
      : ''
    return json(
      req,
      { error: `No se pudo completar el perfil. Verifica los datos e intenta de nuevo.${rollbackDetail}` },
      422
    )
  }
  if (profileResult.error || !profileResult.data) {
    const rollbackSucceeded = await rollbackAuthUser(admin, created.user.id)
    const rollbackDetail = !rollbackSucceeded
      ? ' No se pudo revertir la cuenta de Auth; contacta al proveedor.'
      : ''
    return json(
      req,
      {
        error: `No se pudo completar el perfil: ${
          profileResult.error?.message ?? 'No se encontró el perfil creado.'
        }${rollbackDetail}`,
      },
      422
    )
  }
  profile = profileResult.data as Record<string, unknown>

  const organizationData = profile.organizations as { name?: string | null } | null
  return json(
    req,
    {
      ok: true,
      userId: created.user.id,
      user: {
        id: profile.id,
        email,
        name: profile.full_name,
        role: profile.role,
        departmentId: profile.department_id,
        zoneId: profile.zone_id,
        phone: profile.phone,
        organizationId: profile.organization_id,
        organizationName: organizationData?.name ?? null,
      },
    },
    201
  )
})
