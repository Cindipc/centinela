import { getSupabase } from '../supabase/client'
import { invokeEdgeFunction } from './edgeFunctionsApi'
import {
  AUDIT_SELECT,
  PROFILE_SELECT,
  mapAuditLog,
  mapLicense,
  mapOrganization,
  mapProfile,
} from './mappers'
import {
  createLicense,
  getLicenseUsage as getOrganizationLicenseUsage,
  getLicenses,
  getOrganization,
  getOrganizations,
  getPlatformStats,
  updateLicense,
  updateOrganization,
} from './organizationsApi'
import { createUser } from './usersApi'
import { getIncidents } from './incidentsApi'
import { getEquipment } from './equipmentApi'
import { getZones } from './zonesApi'
import { getPanicAlerts } from './emergencyApi'
import type {
  AuditLog,
  DbAuditLogRow,
  DbLicenseRow,
  DbOrganizationRow,
  DbProfileRow,
  License,
  LicenseUsage,
  Organization,
  OrganizationResult,
  PlatformStats,
  Profile,
} from '../types'

export {
  createLicense,
  getLicenses,
  getOrganization,
  getOrganizations,
  getPlatformStats,
  updateLicense,
  updateOrganization,
}

export interface AuditLogFilters {
  organizationId?: string | null
  userId?: string | null
  action?: 'INSERT' | 'UPDATE' | 'DELETE' | null
  tableName?: string | null
  from?: string | null
  to?: string | null
}

export interface AuditLogPage {
  logs: AuditLog[]
  total: number
  page: number
  pageSize: number
}

export interface AdministratorSummary {
  id: string
  name: string
  email: string
  role: 'admin'
  organizationId: string
  organizationName: string | null
  organizationStatus: string | null
  phone: string | null
}

export interface CreateOrganizationInput {
  organization: {
    name: string
    slug?: string | null
    address?: string | null
    centerLat?: number | null
    centerLng?: number | null
  }
  license: {
    plan: string
    startDate: string
    endDate: string
    maxUsers: number
    maxZones: number
    notes?: string | null
  }
  admin: {
    fullName: string
    email: string
    password: string
    phone?: string | null
  }
}

export async function createOrganizationWithLicense(input: CreateOrganizationInput): Promise<{
  organization: Organization
  license: License
  admin: Profile
}> {
  const data = await invokeEdgeFunction<{
    organization?: DbOrganizationRow
    license?: DbLicenseRow
    admin?: { id: string; fullName: string; email: string; organizationId: string }
  }>('create-organization', input)
  if (!data?.organization || !data?.license || !data?.admin) {
    throw new Error('La función no devolvió la universidad, licencia y administrador creados.')
  }

  const organizationRow = data.organization as DbOrganizationRow
  const licenseRow = data.license as DbLicenseRow
  const adminRow = data.admin as { id: string; fullName: string; email: string; organizationId: string }
  return {
    organization: mapOrganization(organizationRow),
    license: mapLicense(licenseRow, 'activa'),
    admin: {
      id: adminRow.id,
      name: adminRow.fullName,
      email: adminRow.email,
      role: 'admin',
      organizationId: adminRow.organizationId,
    },
  }
}

export async function getOrgResults(from: string, to: string): Promise<OrganizationResult[]> {
  const supabase = getSupabase()
  const { data, error } = await supabase.rpc('org_results', { p_from: from, p_to: to })
  if (error) throw new Error(`No se pudieron cargar los resultados por universidad: ${error.message}`)
  return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
    organizationId: String(row.organization_id ?? ''),
    organizationName: String(row.organization_name ?? ''),
    organizationStatus: row.org_status as OrganizationResult['organizationStatus'],
    licenseStatus: row.license_status as OrganizationResult['licenseStatus'],
    plan: (row.plan as string | null) ?? null,
    endDate: (row.end_date as string | null) ?? null,
    maxUsers: row.max_users == null ? null : Number(row.max_users),
    userCount: Number(row.user_count ?? 0),
    adminId: (row.admin_id as string | null) ?? null,
    adminName: (row.admin_name as string | null) ?? null,
    adminEmail: (row.admin_email as string | null) ?? null,
    incidentsTotal: Number(row.incidents_total ?? 0),
    incidentsOpen: Number(row.incidents_open ?? 0),
    incidentsResolved: Number(row.incidents_resolved ?? 0),
    criticalOpen: Number(row.critical_open ?? 0),
    avgResponseMinutes:
      row.avg_response_minutes == null ? null : Number(row.avg_response_minutes),
    panicActive: Number(row.panic_active ?? 0),
    lastActivity: (row.last_activity as string | null) ?? null,
  }))
}

export async function getLicenseUsage(): Promise<LicenseUsage[]> {
  const organizations = await getOrganizations()
  return Promise.all(organizations.map((organization) => getOrganizationLicenseUsage(organization.id)))
}

export async function getAdmins(): Promise<AdministratorSummary[]> {
  const data = await invokeEdgeFunction<{ administrators?: unknown }>('list-admins', {})
  if (!Array.isArray(data?.administrators)) {
    throw new Error('La función no devolvió la lista de administradores.')
  }
  return data.administrators as AdministratorSummary[]
}

export async function createAdministrator(input: Parameters<typeof createUser>[0]): Promise<Profile> {
  if (input.role !== 'admin') throw new Error('Solo se puede crear el rol administrador desde este flujo.')
  return createUser(input)
}

async function invokeUserAction(
  functionName: 'reset-user-password' | 'delete-user',
  body: Record<string, unknown>
): Promise<void> {
  const data = await invokeEdgeFunction<{ message?: unknown; error?: unknown }>(functionName, body)
  if (data?.error) throw new Error(String(data.error))
}

export function resetUserPassword(userId: string, password: string): Promise<void> {
  return invokeUserAction('reset-user-password', { userId, password })
}

export function deleteUser(userId: string): Promise<void> {
  return invokeUserAction('delete-user', { userId })
}

export async function getAuditLogs(
  filters: AuditLogFilters = {},
  page = 1,
  pageSize = 50
): Promise<AuditLogPage> {
  const supabase = getSupabase()
  const safePage = Math.max(1, Math.floor(page))
  const safePageSize = Math.min(100, Math.max(1, Math.floor(pageSize)))
  const from = (safePage - 1) * safePageSize
  let query = supabase
    .from('audit_logs')
    .select(AUDIT_SELECT, { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(from, from + safePageSize - 1)

  if (filters.organizationId) query = query.eq('organization_id', filters.organizationId)
  if (filters.userId) query = query.eq('user_id', filters.userId)
  if (filters.action) query = query.eq('action', filters.action)
  if (filters.tableName) query = query.eq('table_name', filters.tableName)
  if (filters.from) query = query.gte('created_at', filters.from)
  if (filters.to) {
    const endOfDay = filters.to.length === 10 ? `${filters.to}T23:59:59.999Z` : filters.to
    query = query.lte('created_at', endOfDay)
  }

  const { data, error, count } = await query
  if (error) throw new Error(`No se pudo cargar la bitácora: ${error.message}`)
  return {
    logs: (data ?? []).map((row) => mapAuditLog(row as unknown as DbAuditLogRow)),
    total: count ?? 0,
    page: safePage,
    pageSize: safePageSize,
  }
}

export async function getOrganizationDetails(organizationId: string): Promise<{
  organization: Organization | null
  users: Profile[]
  incidents: Awaited<ReturnType<typeof getIncidents>>
  equipment: Awaited<ReturnType<typeof getEquipment>>
  zones: Awaited<ReturnType<typeof getZones>>
  panics: Awaited<ReturnType<typeof getPanicAlerts>>
}> {
  const [organization, profiles, incidents, equipment, zones, panics] = await Promise.all([
    getOrganization(organizationId),
    (async () => {
      const supabase = getSupabase()
      const { data, error } = await supabase
        .from('profiles')
        .select(PROFILE_SELECT)
        .eq('organization_id', organizationId)
        .order('full_name')
      if (error) throw error
      return (data ?? []).map((row) => mapProfile(row as unknown as DbProfileRow))
    })(),
    getIncidents(organizationId),
    getEquipment(organizationId),
    getZones(organizationId),
    getPanicAlerts(undefined, organizationId),
  ])
  return { organization, users: profiles, incidents, equipment, zones, panics }
}

export type SuperadminStats = PlatformStats
export type SuperadminLicense = License
