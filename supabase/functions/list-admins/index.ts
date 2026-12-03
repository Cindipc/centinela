import { authorize, json, serve } from '../_shared/http.ts'

serve('list-admins', async (req) => {
  if (req.method !== 'POST') return json(req, { error: 'Método no permitido.' }, 405)

  const authorization = await authorize(req)
  if (!authorization.ok) return authorization.response
  if (authorization.caller.role !== 'superadmin') {
    return json(req, { error: 'Solo el superadmin puede consultar administradores globales.' }, 403)
  }

  const { data: profiles, error: profilesError } = await authorization.admin
    .from('profiles')
    .select('id, full_name, role, department_id, zone_id, phone, organization_id, organizations(name, status)')
    .eq('role', 'admin')
    .order('full_name')
  if (profilesError) {
    return json(req, { error: `No se pudieron cargar los administradores: ${profilesError.message}` }, 500)
  }

  const authUsers = new Map<string, string>()
  for (let page = 1; ; page += 1) {
    const { data, error } = await authorization.admin.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) {
      return json(req, { error: `No se pudieron consultar las cuentas: ${error.message}` }, 500)
    }
    for (const user of data.users) authUsers.set(user.id, user.email ?? '')
    if (data.users.length < 1000) break
  }

  return json(
    req,
    {
      administrators: (profiles ?? []).map((profile) => {
        const organization = profile.organizations as { name?: string | null; status?: string | null } | null
        return {
          id: profile.id,
          name: profile.full_name,
          email: authUsers.get(profile.id) ?? '',
          role: profile.role,
          organizationId: profile.organization_id,
          organizationName: organization?.name ?? null,
          organizationStatus: organization?.status ?? null,
          phone: profile.phone,
        }
      }),
    }
  )
})
