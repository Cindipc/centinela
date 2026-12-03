import type {
  Incident,
  Equipment,
  Notification,
  Profile,
  Zone,
  Department,
  EmergencyContact,
  PanicAlert,
  GeoPoint,
  DbIncidentRow,
  DbIncidentHistoryRow,
  IncidentHistoryEntry,
  DbEquipmentRow,
  DbNotificationRow,
  DbProfileRow,
  DbZoneRow,
  DbDepartmentRow,
  DbEmergencyContactRow,
  DbPanicAlertRow,
  DbOrganizationRow,
  DbLicenseRow,
  DbAuditLogRow,
  Organization,
  License,
  AuditLog,
} from '../types'

// ================= Perfiles =================
export const PROFILE_SELECT =
  'id, full_name, role, department_id, zone_id, phone, organization_id, organizations(name)'

export function mapProfile(row: DbProfileRow, email = ''): Profile {
  return {
    id: row.id,
    email,
    name: row.full_name,
    role: row.role,
    departmentId: row.department_id ?? null,
    zoneId: row.zone_id ?? null,
    phone: row.phone ?? null,
    organizationId: row.organization_id ?? null,
    organizationName: row.organizations?.name ?? null,
  }
}

// ================= Geometría (PostGIS) =================
// PostgREST devuelve geography como GeoJSON (objeto o texto JSON) o como WKB
// hex. Se normaliza a { lat, lng } para pintar en el mapa.
export function parsePoint(value: unknown): GeoPoint | null {
  if (value === null || value === undefined) return null
  if (Array.isArray(value)) return parsePoint({ type: 'Point', coordinates: value })
  if (typeof value === 'string') {
    const text = value.trim()
    if (text.startsWith('{') || text.startsWith('[')) {
      try {
        return parsePoint(JSON.parse(text))
      } catch {
        return null
      }
    }
    if (/^(?:[0-9a-f]{2}){21,}$/i.test(text)) return parseEwkbHex(text)
    return null
  }
  if (typeof value === 'object') {
    const coords = (value as { coordinates?: unknown }).coordinates
    if (Array.isArray(coords) && coords.length >= 2) {
      const lng = Number(coords[0])
      const lat = Number(coords[1])
      return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null
    }
  }
  return null
}

function parseEwkbHex(hex: string): GeoPoint | null {
  try {
    const bytes = new Uint8Array(hex.length / 2)
    for (let i = 0; i < bytes.length; i++) {
      const byte = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16)
      if (!Number.isFinite(byte)) return null
      bytes[i] = byte
    }
    if (bytes.length < 5) return null
    const littleEndian = bytes[0] === 1
    const view = new DataView(bytes.buffer)
    const geometryType = view.getUint32(1, littleEndian)
    if ((geometryType & 0xff) !== 1) return null
    const coordinatesAt = (geometryType & 0x20000000) !== 0 ? 9 : 5
    if (bytes.length < coordinatesAt + 16) return null
    const lng = view.getFloat64(coordinatesAt, littleEndian)
    const lat = view.getFloat64(coordinatesAt + 8, littleEndian)
    return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null
  } catch {
    return null
  }
}

// ================= Incidents =================
export const INCIDENT_SELECT = `
  id, code, organization_id, type, category, title, description, photo_url, location,
  zone_id, location_source, location_accuracy_m, equipment_id, priority, status, reported_by, assigned_to,
  resolution_note, created_at, updated_at, resolved_at,
  zones(name, location),
  reporter:reported_by(full_name),
  assignee:assigned_to(full_name)
`

export function mapIncident(row: DbIncidentRow): Incident {
  return {
    id: row.id,
    code: row.code,
    organizationId: row.organization_id ?? null,
    type: row.type,
    category: row.category ?? null,
    title: row.title,
    description: row.description ?? null,
    photoUrl: row.photo_url ?? null,
    zoneId: row.zone_id ?? null,
    zone: row.zones?.name ?? null,
    location: parsePoint(row.location) ?? parsePoint(row.zones?.location),
    locationSource: row.location_source ?? null,
    locationAccuracyM: row.location_accuracy_m ?? null,
    equipmentId: row.equipment_id ?? null,
    priority: row.priority,
    status: row.status,
    reportedBy: row.reported_by ?? null,
    reportedByName: row.reporter?.full_name ?? null,
    assignedTo: row.assigned_to ?? null,
    assignedToName: row.assignee?.full_name ?? null,
    resolutionNote: row.resolution_note ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    resolvedAt: row.resolved_at ?? null,
  }
}

export const INCIDENT_HISTORY_SELECT = `
  id, organization_id, incident_id, from_status, to_status,
  changed_by, assigned_to, note, created_at,
  actor:changed_by(full_name),
  assignee:assigned_to(full_name)
`

export function mapIncidentHistory(row: DbIncidentHistoryRow): IncidentHistoryEntry {
  return {
    id: row.id,
    organizationId: row.organization_id ?? null,
    incidentId: row.incident_id,
    fromStatus: row.from_status ?? null,
    toStatus: row.to_status,
    changedBy: row.changed_by ?? null,
    changedByName: row.actor?.full_name ?? null,
    assignedTo: row.assigned_to ?? null,
    assignedToName: row.assignee?.full_name ?? null,
    note: row.note ?? null,
    createdAt: row.created_at,
  }
}

// ================= Equipment =================
export const EQUIPMENT_SELECT = `
  id, organization_id, name, category, serial_number, zone_id, assigned_to, status, created_at,
  zones(name),
  assignee:assigned_to(full_name)
`

export function mapEquipment(row: DbEquipmentRow): Equipment {
  return {
    id: row.id,
    organizationId: row.organization_id ?? null,
    name: row.name,
    category: row.category,
    serialNumber: row.serial_number ?? null,
    zoneId: row.zone_id ?? null,
    zone: row.zones?.name ?? null,
    assignedTo: row.assigned_to ?? null,
    assignedToName: row.assignee?.full_name ?? null,
    status: row.status,
    createdAt: row.created_at,
  }
}

// ================= Notifications =================
export const NOTIFICATION_SELECT = `
  id, organization_id, title, message, related_incident_id, related_maintenance_schedule_id, is_read, created_at,
  incident:incidents(title)
`

export function mapNotification(row: DbNotificationRow): Notification {
  return {
    id: row.id,
    organizationId: row.organization_id ?? null,
    title: row.title,
    message: row.message ?? null,
    relatedIncidentId: row.related_incident_id ?? null,
    relatedMaintenanceScheduleId: row.related_maintenance_schedule_id ?? null,
    relatedIncidentTitle: row.incident?.title ?? null,
    read: row.is_read,
    createdAt: row.created_at,
  }
}

// ================= Zonas y departamentos =================
export const ZONE_SELECT = 'id, organization_id, name, building, department_id, location'

export function mapZone(row: DbZoneRow): Zone {
  return {
    id: row.id,
    organizationId: row.organization_id ?? null,
    name: row.name,
    building: row.building,
    departmentId: row.department_id,
    location: parsePoint(row.location),
  }
}

export function mapDepartment(row: DbDepartmentRow): Department {
  return { id: row.id, name: row.name, responsibleId: row.responsible_id }
}

// ================= Contactos de confianza =================
export const CONTACT_SELECT = 'id, user_id, name, phone, relation, created_at'

export function mapEmergencyContact(row: DbEmergencyContactRow): EmergencyContact {
  return {
    id: row.id,
    userId: row.user_id ?? '',
    name: row.name,
    phone: row.phone,
    relation: row.relation ?? null,
    createdAt: row.created_at,
  }
}

// ================= Botón de pánico =================
export const PANIC_SELECT = `
  id, organization_id, user_id, status, zone_id, location, created_at, resolved_at,
  zones(name),
  reporter:user_id(full_name)
`

export function mapPanicAlert(row: DbPanicAlertRow): PanicAlert {
  const point = parsePoint(row.location)
  return {
    id: row.id,
    organizationId: row.organization_id ?? null,
    userId: row.user_id ?? '',
    userName: row.reporter?.full_name ?? null,
    status: row.status,
    zone: row.zones?.name ?? null,
    latitude: point?.lat ?? null,
    longitude: point?.lng ?? null,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
  }
}

// ================= Universidades, licencias y auditoría =================
export const ORGANIZATION_SELECT =
  'id, name, slug, address, center_lat, center_lng, status, created_at'

export function mapOrganization(row: DbOrganizationRow): Organization {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug ?? null,
    address: row.address ?? null,
    centerLat: row.center_lat ?? null,
    centerLng: row.center_lng ?? null,
    status: row.status,
    createdAt: row.created_at,
  }
}

export const LICENSE_SELECT = `
  id, organization_id, plan, status, start_date, end_date, max_users, max_zones,
  notes, created_at, organizations(name)
`

export function mapLicense(
  row: DbLicenseRow,
  effectiveStatus: License['effectiveStatus']
): License {
  return {
    id: row.id,
    organizationId: row.organization_id,
    organizationName: row.organizations?.name ?? null,
    plan: row.plan,
    status: row.status,
    effectiveStatus,
    startDate: row.start_date,
    endDate: row.end_date,
    maxUsers: row.max_users,
    maxZones: row.max_zones,
    notes: row.notes ?? null,
    createdAt: row.created_at,
  }
}

export const AUDIT_SELECT = `
  id, organization_id, user_id, action, table_name, record_id, old_data, new_data,
  created_at, organizations(name), actor:user_id(full_name)
`

export function mapAuditLog(row: DbAuditLogRow): AuditLog {
  return {
    id: row.id,
    organizationId: row.organization_id ?? null,
    organizationName: row.organizations?.name ?? null,
    userId: row.user_id ?? null,
    userName: row.actor?.full_name ?? null,
    action: row.action,
    tableName: row.table_name,
    recordId: row.record_id ?? null,
    oldData: row.old_data ?? null,
    newData: row.new_data ?? null,
    createdAt: row.created_at,
  }
}