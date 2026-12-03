import { getSupabase } from '../supabase/client'
import type { IncidentStatistics, IncidentStatisticsFilters, IncidentStatus } from '../types'

interface StatisticsIncident {
  id: string
  type: 'seguridad' | 'equipo'
  status: IncidentStatus
  priority: 'low' | 'medium' | 'high' | 'critical'
  created_at: string
  resolved_at: string | null
  zone_id: string | null
  reported_by: string | null
  zones?: { name: string | null } | { name: string | null }[] | null
}

interface StatisticsHistory {
  incident_id: string
  to_status: IncidentStatus
  created_at: string
}

interface ReporterDepartment {
  id: string
  department_id: string | null
  departments?: { name: string | null } | { name: string | null }[] | null
}

interface DepartmentInfo {
  id: string | null
  name: string
}

const TYPE_LABELS = { seguridad: 'Seguridad', equipo: 'Equipo' } as const
const STATUS_LABELS: Record<IncidentStatus, string> = {
  reportado: 'Reportado',
  asignado: 'Asignado',
  en_atencion: 'En atención',
  resuelto: 'Resuelto',
}
const PRIORITY_LABELS = {
  low: 'Baja',
  medium: 'Media',
  high: 'Alta',
  critical: 'Crítica',
} as const

function increment(target: Map<string, number>, key: string): void {
  target.set(key, (target.get(key) ?? 0) + 1)
}

function average(values: number[]): number | null {
  if (!values.length) return null
  return Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10
}

function bucketDate(isoDate: string, grouping: IncidentStatisticsFilters['groupBy']): string {
  const date = new Date(`${isoDate}T00:00:00Z`)
  if (grouping === 'month') return isoDate.slice(0, 7)
  if (grouping === 'week') {
    const weekday = date.getUTCDay() || 7
    date.setUTCDate(date.getUTCDate() - weekday + 1)
  }
  return date.toISOString().slice(0, 10)
}

async function getAllIncidents(filters: IncidentStatisticsFilters): Promise<StatisticsIncident[]> {
  const supabase = getSupabase()
  const endExclusive = new Date(`${filters.to}T00:00:00.000Z`)
  endExclusive.setUTCDate(endExclusive.getUTCDate() + 1)
  const result: StatisticsIncident[] = []
  const pageSize = 1000

  for (let from = 0; ; from += pageSize) {
    let query = supabase
      .from('incidents')
      .select('id, type, status, priority, created_at, resolved_at, zone_id, reported_by, zones(name)')
      .eq('organization_id', filters.organizationId)
      .gte('created_at', `${filters.from}T00:00:00.000Z`)
      .lt('created_at', endExclusive.toISOString())
      .order('created_at', { ascending: true })
      .range(from, from + pageSize - 1)
    if (filters.type) query = query.eq('type', filters.type)
    if (filters.status) query = query.eq('status', filters.status)
    if (filters.zoneId) query = query.eq('zone_id', filters.zoneId)
    const { data, error } = await query
    if (error) throw error
    const page = (data ?? []) as StatisticsIncident[]
    result.push(...page)
    if (page.length < pageSize) break
  }
  return result
}

async function getHistories(incidentIds: string[]): Promise<StatisticsHistory[]> {
  if (!incidentIds.length) return []
  const supabase = getSupabase()
  const result: StatisticsHistory[] = []
  for (let offset = 0; offset < incidentIds.length; offset += 100) {
    const ids = incidentIds.slice(offset, offset + 100)
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase
        .from('incident_status_history')
        .select('incident_id, to_status, created_at')
        .in('incident_id', ids)
        .in('to_status', ['asignado', 'en_atencion'])
        .order('created_at', { ascending: true })
        .range(from, from + 999)
      if (error) throw error
      const page = (data ?? []) as StatisticsHistory[]
      result.push(...page)
      if (page.length < 1000) break
    }
  }
  return result
}

async function getReporterDepartments(incidents: StatisticsIncident[]): Promise<Map<string, DepartmentInfo>> {
  const ids = [...new Set(incidents.map((incident) => incident.reported_by).filter((id): id is string => !!id))]
  const result = new Map<string, DepartmentInfo>()
  if (!ids.length) return result

  const supabase = getSupabase()
  for (let offset = 0; offset < ids.length; offset += 100) {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, department_id, departments(name)')
      .in('id', ids.slice(offset, offset + 100))
    if (error) throw error
    for (const profile of (data ?? []) as ReporterDepartment[]) {
      const department = Array.isArray(profile.departments)
        ? profile.departments[0]
        : profile.departments
      result.set(profile.id, {
        id: profile.department_id,
        name: department?.name ?? 'Sin departamento',
      })
    }
  }
  return result
}

export async function getIncidentStatistics(
  filters: IncidentStatisticsFilters
): Promise<IncidentStatistics> {
  if (!filters.organizationId) throw new Error('No se pudo determinar la universidad activa.')
  if (filters.from > filters.to) throw new Error('La fecha inicial debe ser anterior a la fecha final.')

  const allIncidents = await getAllIncidents(filters)
  const departmentInfo = await getReporterDepartments(allIncidents)
  const incidents = filters.departmentId
    ? allIncidents.filter((incident) => {
        const reporterId = incident.reported_by
        return reporterId && departmentInfo.get(reporterId)?.id === filters.departmentId
      })
    : allIncidents
  const histories = await getHistories(incidents.map((incident) => incident.id))
  const firstResponse = new Map<string, string>()
  for (const history of histories) {
    if (!firstResponse.has(history.incident_id)) firstResponse.set(history.incident_id, history.created_at)
  }

  const typeCounts = new Map<string, number>()
  const priorityCounts = new Map<string, number>()
  const zoneCounts = new Map<string, number>()
  const departmentCounts = new Map<string, number>()
  const timeCounts = new Map<string, number>()
  const responseMinutes: number[] = []
  const resolutionMinutes: number[] = []

  for (const incident of incidents) {
    increment(typeCounts, TYPE_LABELS[incident.type])
    increment(priorityCounts, PRIORITY_LABELS[incident.priority])
    const zone = Array.isArray(incident.zones) ? incident.zones[0] : incident.zones
    increment(zoneCounts, zone?.name ?? 'Sin zona')
    const reporterId = incident.reported_by
    increment(
      departmentCounts,
      reporterId ? departmentInfo.get(reporterId)?.name ?? 'Sin departamento' : 'Sin departamento'
    )
    increment(timeCounts, bucketDate(incident.created_at.slice(0, 10), filters.groupBy))

    const responseAt = firstResponse.get(incident.id)
    if (responseAt) {
      const elapsed = (Date.parse(responseAt) - Date.parse(incident.created_at)) / 60_000
      if (Number.isFinite(elapsed) && elapsed >= 0) responseMinutes.push(elapsed)
    }
    if (incident.resolved_at) {
      const elapsed = (Date.parse(incident.resolved_at) - Date.parse(incident.created_at)) / 60_000
      if (Number.isFinite(elapsed) && elapsed >= 0) resolutionMinutes.push(elapsed)
    }
  }

  const distribution = (counts: Map<string, number>) =>
    [...counts].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count)
  const total = incidents.length
  return {
    generatedAt: new Date().toISOString(),
    from: filters.from,
    to: filters.to,
    metrics: {
      total,
      pending: incidents.filter((incident) => incident.status === 'reportado' || incident.status === 'asignado').length,
      inAttention: incidents.filter((incident) => incident.status === 'en_atencion').length,
      resolved: incidents.filter((incident) => incident.status === 'resuelto').length,
      averageResponseMinutes: average(responseMinutes),
      averageResolutionMinutes: average(resolutionMinutes),
    },
    byType: distribution(typeCounts),
    byPriority: distribution(priorityCounts),
    byZone: distribution(zoneCounts),
    byDepartment: distribution(departmentCounts),
    overTime: [...timeCounts]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([label, count]) => ({ label, count })),
  }
}

export const STATISTICS_LABELS = { TYPE_LABELS, STATUS_LABELS, PRIORITY_LABELS }
