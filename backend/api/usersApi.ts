import { getSupabase } from '../supabase/client'
import { PROFILE_SELECT, mapProfile } from './mappers'
import type { Profile, NewUserInput, ProfileUpdateInput, DbProfileRow } from '../types'
import { assertLicenseWritable } from '../utils/licenseAccess'
import { invokeEdgeFunction } from './edgeFunctionsApi'

const CREATE_USER_FUNCTION = 'create-user'

/**
 * Alta de usuarios cerrada: no existe signup público. La creación real ocurre
 * en la Edge Function "create-user", que valida el rol admin/superadmin
 * y usa el service role key (que nunca viaja al navegador).
 */
export async function createUser(input: NewUserInput): Promise<Profile> {
  const result = await invokeEdgeFunction<{ user?: Profile }>(CREATE_USER_FUNCTION, {
    fullName: input.fullName,
    email: input.email,
    password: input.password,
    role: input.role,
    departmentId: input.departmentId ?? null,
    zoneId: input.zoneId ?? null,
    phone: input.phone ?? null,
    organizationId: input.organizationId ?? null,
  })
  if (!result?.user) {
    throw new Error('La Edge Function no devolvió el usuario creado.')
  }
  return result.user
}

/** Personal de la universidad conectada, filtrado por RLS. */
export async function getProfiles(): Promise<Profile[]> {
  const supabase = getSupabase()
  const query = supabase
    .from('profiles')
    .select(PROFILE_SELECT)
    .neq('role', 'admin')
    .order('full_name')
  const { data, error } = await query
  if (error) throw error
  return (data ?? []).map((r) => mapProfile(r as unknown as DbProfileRow))
}

/** Edición de perfil dentro de la propia universidad (RLS + triggers validan). */
export async function updateProfile(id: string, patch: ProfileUpdateInput): Promise<Profile> {
  await assertLicenseWritable()
  if (patch.role === 'superadmin' || patch.role === 'admin') {
    throw new Error('Solo el superadmin puede asignar el rol administrador; superadmin se asigna manualmente.')
  }
  const supabase = getSupabase()
  const dbPatch: Record<string, unknown> = {}
  if (patch.fullName !== undefined) dbPatch.full_name = patch.fullName
  if (patch.role !== undefined) dbPatch.role = patch.role
  if (patch.departmentId !== undefined) dbPatch.department_id = patch.departmentId
  if (patch.zoneId !== undefined) dbPatch.zone_id = patch.zoneId
  if (patch.phone !== undefined) dbPatch.phone = patch.phone

  const { data, error } = await supabase
    .from('profiles')
    .update(dbPatch)
    .eq('id', id)
    .select(PROFILE_SELECT)
    .single()
  if (error) throw error
  return mapProfile(data as unknown as DbProfileRow)
}
