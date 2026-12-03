import { getSupabase } from '../supabase/client'
import { getDepartments, getStaff, getZones } from './zonesApi'
import { getEquipment } from './equipmentApi'
import type {
  Department,
  Equipment,
  MaintenanceRecord,
  MaintenanceRecordInput,
  MaintenanceSchedule,
  MaintenanceScheduleInput,
  Profile,
  Zone,
} from '../types'
import { assertLicenseWritable } from '../utils/licenseAccess'

interface DbMaintenanceSchedule {
  id: string
  organization_id: string
  equipment_id: string
  department_id: string | null
  assigned_to: string
  frequency: MaintenanceSchedule['frequency']
  start_date: string
  next_due_at: string
  is_active: boolean
  instructions: string | null
  created_by: string
  created_at: string
  updated_at: string
}

interface DbMaintenanceRecord {
  id: string
  organization_id: string
  schedule_id: string | null
  equipment_id: string
  performed_by: string
  performed_at: string
  equipment_status: MaintenanceRecord['equipmentStatus']
  activities: string
  observations: string | null
  recommendations: string | null
  next_due_at: string | null
}

export interface MaintenanceDashboardData {
  schedules: MaintenanceSchedule[]
  records: MaintenanceRecord[]
  equipment: Equipment[]
  departments: Department[]
  zones: Zone[]
  staff: Profile[]
}

export async function getMaintenanceDashboard(
  organizationId: string
): Promise<MaintenanceDashboardData> {
  if (!organizationId) throw new Error('No se pudo determinar la universidad activa.')
  const supabase = getSupabase()
  const [scheduleResult, recordResult, equipment, departments, zones, staff] = await Promise.all([
    supabase
      .from('maintenance_schedules')
      .select('*')
      .eq('organization_id', organizationId)
      .order('next_due_at'),
    supabase
      .from('maintenance_records')
      .select('*')
      .eq('organization_id', organizationId)
      .order('performed_at', { ascending: false }),
    getEquipment(organizationId),
    getDepartments(),
    getZones(organizationId),
    getStaff(organizationId),
  ])
  if (scheduleResult.error) throw scheduleResult.error
  if (recordResult.error) throw recordResult.error

  const scheduleRows = (scheduleResult.data ?? []) as DbMaintenanceSchedule[]
  const recordRows = (recordResult.data ?? []) as DbMaintenanceRecord[]
  const equipmentById = new Map(equipment.map((item) => [item.id, item]))
  const departmentsById = new Map(departments.map((item) => [item.id, item]))
  const profilesById = new Map(staff.map((item) => [item.id, item]))

  const schedules = scheduleRows.map((row) => {
    const item = equipmentById.get(row.equipment_id)
    if (!item) throw new Error(`El equipo de mantenimiento ${row.equipment_id} no está disponible.`)
    const departmentId = row.department_id ?? zones.find((zone) => zone.id === item.zoneId)?.departmentId ?? null
    const assignedTo = profilesById.get(row.assigned_to)
    if (!assignedTo) throw new Error(`No se encontró el técnico asignado al programa ${row.id}.`)
    return {
      id: row.id,
      organizationId: row.organization_id,
      equipmentId: row.equipment_id,
      equipmentName: item.name,
      serialNumber: item.serialNumber,
      category: item.category,
      equipmentStatus: item.status,
      zone: item.zone,
      departmentId,
      departmentName: departmentId ? departmentsById.get(departmentId)?.name ?? null : null,
      assignedTo: row.assigned_to,
      assignedToName: assignedTo.name,
      frequency: row.frequency,
      startDate: row.start_date,
      nextDueAt: row.next_due_at,
      isActive: row.is_active,
      instructions: row.instructions,
      createdBy: row.created_by,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  })

  const records = recordRows.map((row) => {
    const item = equipmentById.get(row.equipment_id)
    const performer = profilesById.get(row.performed_by)
    return {
      id: row.id,
      organizationId: row.organization_id,
      scheduleId: row.schedule_id,
      equipmentId: row.equipment_id,
      equipmentName: item?.name ?? 'Equipo sin nombre',
      serialNumber: item?.serialNumber ?? null,
      performedBy: row.performed_by,
      performedByName: performer?.name ?? 'Usuario sin nombre',
      performedAt: row.performed_at,
      equipmentStatus: row.equipment_status,
      activities: row.activities,
      observations: row.observations,
      recommendations: row.recommendations,
      nextDueAt: row.next_due_at,
    }
  })

  return { schedules, records, equipment, departments, zones, staff }
}

export async function createMaintenanceSchedule(
  input: MaintenanceScheduleInput
): Promise<void> {
  await assertLicenseWritable()
  const supabase = getSupabase()
  const { error } = await supabase.from('maintenance_schedules').insert({
    organization_id: input.organizationId,
    equipment_id: input.equipmentId,
    department_id: input.departmentId,
    assigned_to: input.assignedTo,
    frequency: input.frequency,
    start_date: input.startDate,
    next_due_at: input.nextDueAt,
    is_active: true,
    instructions: input.instructions,
  })
  if (error) throw error
}

export async function updateMaintenanceSchedule(
  id: string,
  patch: Partial<Pick<MaintenanceScheduleInput, 'assignedTo' | 'frequency' | 'startDate' | 'nextDueAt' | 'instructions'>> & {
    isActive?: boolean
  }
): Promise<void> {
  await assertLicenseWritable()
  const dbPatch: Record<string, unknown> = {}
  if (patch.assignedTo !== undefined) dbPatch.assigned_to = patch.assignedTo
  if (patch.frequency !== undefined) dbPatch.frequency = patch.frequency
  if (patch.startDate !== undefined) dbPatch.start_date = patch.startDate
  if (patch.nextDueAt !== undefined) dbPatch.next_due_at = patch.nextDueAt
  if (patch.instructions !== undefined) dbPatch.instructions = patch.instructions
  if (patch.isActive !== undefined) dbPatch.is_active = patch.isActive
  if (Object.keys(dbPatch).length === 0) return

  const supabase = getSupabase()
  const { data, error } = await supabase
    .from('maintenance_schedules')
    .update(dbPatch)
    .eq('id', id)
    .select('id')
  if (error) throw error
  if (!data?.length) throw new Error('No se encontró el programa de mantenimiento o no tienes permiso.')
}

export async function completeMaintenance(
  input: MaintenanceRecordInput
): Promise<{ recordId: string; nextDueAt: string }> {
  await assertLicenseWritable()
  const supabase = getSupabase()
  const { data, error } = await supabase.rpc('complete_maintenance_record', {
    p_schedule_id: input.scheduleId,
    p_equipment_status: input.equipmentStatus,
    p_activities: input.activities,
    p_observations: input.observations,
    p_recommendations: input.recommendations,
    p_next_due_at: input.nextDueAt,
  })
  if (error) throw error
  const result = data as { recordId?: unknown; nextDueAt?: unknown } | null
  if (typeof result?.recordId !== 'string' || typeof result.nextDueAt !== 'string') {
    throw new Error('Supabase no devolvió el registro de mantenimiento esperado.')
  }
  return { recordId: result.recordId, nextDueAt: result.nextDueAt }
}
