import {
  authorize,
  inactiveLicenseMessage,
  json,
  licenseUsage,
  readJson,
  serve,
  text,
} from '../_shared/http.ts'

serve('reset-user-password', async (req) => {
  if (req.method !== 'POST') return json(req, { error: 'Método no permitido.' }, 405)

  const authorization = await authorize(req)
  if (!authorization.ok) return authorization.response
  const { caller, admin } = authorization
  if (caller.role !== 'admin' && caller.role !== 'superadmin') {
    return json(req, { error: 'Solo un administrador puede restablecer contraseñas.' }, 403)
  }

  const body = await readJson(req)
  if (!body) return json(req, { error: 'El cuerpo JSON no es válido.' }, 400)
  const userId = text(body.userId)
  const password = typeof body.password === 'string' ? body.password : ''
  if (!userId) return json(req, { error: 'Indica el usuario.' }, 400)
  if (password.length < 8) {
    return json(req, { error: 'La contraseña temporal debe tener al menos 8 caracteres.' }, 400)
  }

  const { data: target, error: targetError } = await admin
    .from('profiles')
    .select('id, role, organization_id')
    .eq('id', userId)
    .maybeSingle()
  if (targetError) return json(req, { error: `No se pudo validar el usuario: ${targetError.message}` }, 500)
  if (!target) return json(req, { error: 'El usuario no existe.' }, 404)
  if (target.role === 'superadmin') {
    return json(req, { error: 'No se pueden restablecer contraseñas de superadmins desde esta función.' }, 403)
  }
  if (
    caller.role === 'admin' &&
    (target.role === 'admin' || target.organization_id !== caller.organizationId)
  ) {
    return json(req, { error: 'Solo puedes gestionar usuarios de tu universidad que no sean administradores.' }, 403)
  }
  if (!target.organization_id) {
    return json(req, { error: 'El usuario no tiene una universidad asignada.' }, 409)
  }
  const { data: organization, error: organizationError } = await admin
    .from('organizations')
    .select('status')
    .eq('id', target.organization_id)
    .maybeSingle()
  if (organizationError) {
    return json(req, { error: `No se pudo validar la universidad: ${organizationError.message}` }, 500)
  }
  if (!organization || organization.status !== 'activa') {
    return json(req, { error: 'La universidad está suspendida.' }, 409)
  }

  const usageResult = await licenseUsage(req, admin, target.organization_id)
  if (!usageResult.ok) return usageResult.response
  if (usageResult.usage.status !== 'activa') {
    return json(req, { error: inactiveLicenseMessage(usageResult.usage.status) }, 409)
  }

  const { data: authUser, error: authError } = await admin.auth.admin.getUserById(userId)
  if (authError || !authUser.user) {
    return json(req, { error: `No se pudo validar la cuenta: ${authError?.message ?? 'cuenta no encontrada'}` }, 404)
  }
  const { error: updateError } = await admin.auth.admin.updateUserById(userId, {
    password,
    user_metadata: {
      ...authUser.user.user_metadata,
      must_change_password: true,
    },
  })
  if (updateError) return json(req, { error: `No se pudo restablecer la contraseña: ${updateError.message}` }, 400)

  return json(req, { message: 'Contraseña restablecida. El usuario deberá cambiarla al iniciar sesión.' })
})
