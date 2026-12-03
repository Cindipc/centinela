import {
  authorize,
  inactiveLicenseMessage,
  json,
  licenseUsage,
  readJson,
  serve,
  text,
} from '../_shared/http.ts'

serve('delete-user', async (req) => {
  if (req.method !== 'POST') return json(req, { error: 'Método no permitido.' }, 405)

  const authorization = await authorize(req)
  if (!authorization.ok) return authorization.response
  const { caller, admin } = authorization
  if (caller.role !== 'admin' && caller.role !== 'superadmin') {
    return json(req, { error: 'Solo un administrador puede desactivar usuarios.' }, 403)
  }

  const body = await readJson(req)
  if (!body) return json(req, { error: 'El cuerpo JSON no es válido.' }, 400)
  const userId = text(body.userId)
  if (!userId) return json(req, { error: 'Indica el usuario.' }, 400)
  if (userId === caller.id) return json(req, { error: 'No puedes eliminar tu propia cuenta.' }, 403)

  const { data: target, error: targetError } = await admin
    .from('profiles')
    .select('id, role, organization_id')
    .eq('id', userId)
    .maybeSingle()
  if (targetError) return json(req, { error: `No se pudo validar el usuario: ${targetError.message}` }, 500)
  if (!target) return json(req, { error: 'El usuario no existe.' }, 404)
  if (target.role === 'superadmin') {
    return json(req, { error: 'No se pueden eliminar cuentas superadmin desde esta función.' }, 403)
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

  const { error: deleteError } = await admin.auth.admin.deleteUser(userId)
  if (deleteError) return json(req, { error: `No se pudo desactivar el usuario: ${deleteError.message}` }, 400)
  return json(req, { message: 'Usuario eliminado correctamente.' })
})
