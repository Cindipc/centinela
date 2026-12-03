import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.116.0'
import { authorize, json, logUnexpectedError, readJson, serve, text } from '../_shared/http.ts'

type CreatedIds = {
  organizationId: string | null
  userId: string | null
}

async function rollback(
  admin: SupabaseClient,
  created: CreatedIds
): Promise<string[]> {
  const failures: string[] = []
  if (created.userId) {
    try {
      const { error } = await admin.auth.admin.deleteUser(created.userId)
      if (error) failures.push('No se pudo revertir la cuenta de Auth.')
    } catch {
      failures.push('No se pudo revertir la cuenta de Auth.')
    }
  }
  if (created.organizationId) {
    try {
      const { error } = await admin.from('organizations').delete().eq('id', created.organizationId)
      if (error) failures.push('No se pudo revertir la universidad y su licencia.')
    } catch {
      failures.push('No se pudo revertir la universidad y su licencia.')
    }
  }
  return failures
}

serve('create-organization', async (req) => {
  if (req.method !== 'POST') return json(req, { error: 'Método no permitido.' }, 405)

  const authorization = await authorize(req)
  if (!authorization.ok) return authorization.response
  const { caller, admin } = authorization
  if (caller.role !== 'superadmin') {
    return json(req, { error: 'Solo el superadmin puede crear universidades, licencias y administradores.' }, 403)
  }

  const body = await readJson(req)
  if (!body) return json(req, { error: 'El cuerpo JSON no es válido.' }, 400)
  const organization = body.organization as Record<string, unknown> | null
  const license = body.license as Record<string, unknown> | null
  const administrator = body.admin as Record<string, unknown> | null
  if (!organization || !license || !administrator) {
    return json(req, { error: 'Indica los datos de universidad, licencia y administrador.' }, 400)
  }

  const name = text(organization.name)
  const email = text(administrator.email).toLowerCase()
  const fullName = text(administrator.fullName)
  const password = typeof administrator.password === 'string' ? administrator.password : ''
  const plan = text(license.plan)
  const startDate = text(license.startDate)
  const endDate = text(license.endDate)
  const maxUsers = Number(license.maxUsers)
  const maxZones = Number(license.maxZones)
  const today = new Date().toISOString().slice(0, 10)

  if (!name || !plan || !fullName) {
    return json(req, { error: 'El nombre de la universidad, el plan y el nombre del administrador son obligatorios.' }, 400)
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json(req, { error: 'El correo del administrador no es válido.' }, 400)
  }
  if (password.length < 8) {
    return json(req, { error: 'La contraseña temporal debe tener al menos 8 caracteres.' }, 400)
  }
  if (!startDate || !endDate || startDate > today || endDate < today || endDate < startDate) {
    return json(req, { error: 'La licencia debe estar activa y tener fechas válidas para crear al administrador.' }, 400)
  }
  if (!Number.isInteger(maxUsers) || maxUsers < 1 || !Number.isInteger(maxZones) || maxZones < 1) {
    return json(req, { error: 'Los cupos de usuarios y zonas deben ser números enteros mayores que cero.' }, 400)
  }
  if (license.status !== undefined && license.status !== 'activa') {
    return json(req, { error: 'La licencia debe estar activa para crear el administrador inicial.' }, 400)
  }

  const created: CreatedIds = { organizationId: null, userId: null }
  const failAndRollback = async (message: string, status = 400) => {
    const failures = await rollback(admin, created)
    const suffix = failures.length ? ` ${failures.join(' ')}` : ''
    return json(req, { error: `${message}${suffix}` }, failures.length ? 500 : status)
  }

  try {
  const { data: createdOrganization, error: organizationError } = await admin
    .from('organizations')
    .insert({
      name,
      slug: text(organization.slug) || null,
      address: text(organization.address) || null,
      center_lat: organization.centerLat === '' ? null : organization.centerLat ?? null,
      center_lng: organization.centerLng === '' ? null : organization.centerLng ?? null,
      status: 'activa',
    })
    .select('id, name, slug, address, center_lat, center_lng, status, created_at')
    .single()
  if (organizationError || !createdOrganization) {
    return json(
      req,
      { error: `No se pudo crear la universidad: ${organizationError?.message ?? 'resultado vacío'}` },
      400
    )
  }
  created.organizationId = createdOrganization.id

  const { data: createdLicense, error: licenseError } = await admin
    .from('licenses')
    .insert({
      organization_id: createdOrganization.id,
      plan,
      status: 'activa',
      start_date: startDate,
      end_date: endDate,
      max_users: maxUsers,
      max_zones: maxZones,
      notes: text(license.notes) || null,
    })
    .select('id, organization_id, plan, status, start_date, end_date, max_users, max_zones, notes, created_at, organizations(name)')
    .single()
  if (licenseError || !createdLicense) {
    return await failAndRollback(
      `No se pudo crear la licencia: ${licenseError?.message ?? 'resultado vacío'}`,
      400
    )
  }

  const { data: createdAuthUser, error: authError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: { organization_id: createdOrganization.id },
    user_metadata: { full_name: fullName, must_change_password: true },
  })
  if (authError || !createdAuthUser.user) {
    const duplicate = /already been registered|already exists/i.test(authError?.message ?? '')
    return await failAndRollback(
      duplicate ? 'Ese correo ya tiene una cuenta.' : `No se pudo crear el administrador: ${authError?.message}`,
      duplicate ? 409 : 400
    )
  }
  created.userId = createdAuthUser.user.id

  const { error: profileError } = await admin.from('profiles').upsert(
    {
      id: createdAuthUser.user.id,
      full_name: fullName,
      role: 'admin',
      organization_id: createdOrganization.id,
      department_id: null,
      zone_id: null,
      phone: text(administrator.phone) || null,
    },
    { onConflict: 'id' }
  )
  if (profileError) {
    return await failAndRollback(`No se pudo completar el perfil del administrador: ${profileError.message}`, 500)
  }

  return json(
    req,
    {
      organization: createdOrganization,
      license: createdLicense,
      admin: {
        id: createdAuthUser.user.id,
        fullName,
        email,
        organizationId: createdOrganization.id,
      },
    },
    201
  )
  } catch (cause) {
    logUnexpectedError('create-organization', cause)
    const failures = await rollback(admin, created)
    const suffix = failures.length ? ` ${failures.join(' ')}` : ''
    return json(
      req,
      { error: `No se pudo completar el alta. Intenta de nuevo.${suffix}` },
      500
    )
  }
})
