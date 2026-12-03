import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  classifyReport,
  detectRiskZones,
  groupSimilarIncidents,
  suggestDispatch,
} from '../utils/incidentAnalytics.ts'
import type { Incident, StaffCandidate } from '../types/index.ts'

function incident(id: string, overrides: Partial<Incident> = {}): Incident {
  const now = new Date('2026-12-01T12:00:00Z').toISOString()
  return {
    id,
    code: `SEC-${id}`,
    organizationId: 'org-1',
    type: 'seguridad',
    category: null,
    title: 'Reporte de prueba',
    description: null,
    photoUrl: null,
    zoneId: null,
    zone: null,
    location: null,
    locationSource: null,
    locationAccuracyM: null,
    equipmentId: null,
    priority: 'medium',
    status: 'reportado',
    reportedBy: null,
    reportedByName: null,
    assignedTo: null,
    assignedToName: null,
    resolutionNote: null,
    createdAt: now,
    updatedAt: now,
    resolvedAt: null,
    ...overrides,
  }
}

test('detectRiskZones agrupa tres incidencias cercanas y descarta las aisladas', () => {
  const base = { lat: 20.5873, lng: -90.0036 }
  const near = (lat: number, lng: number) => ({ lat: base.lat + lat, lng: base.lng + lng })
  const cluster = detectRiskZones([
    incident('a', { location: base }),
    incident('b', { location: near(0.0002, 0.0002) }),
    incident('c', { location: near(-0.0002, 0.0003) }),
  ])
  assert.equal(cluster.length, 1)
  assert.equal(cluster[0].incidentCount, 3)
  assert.ok(cluster[0].radiusM >= 30)

  assert.equal(
    detectRiskZones([incident('a', { location: base }), incident('b', { location: base })]).length,
    0
  )
})

test('groupSimilarIncidents agrupa reportes similares de la misma zona', () => {
  const common = { zoneId: 'z1', zone: 'Biblioteca', type: 'seguridad' as const }
  const groups = groupSimilarIncidents([
    incident('a', { ...common, title: 'Persona sospechosa en la biblioteca' }),
    incident('b', { ...common, title: 'Persona sospechosa en biblioteca' }),
    incident('c', { title: 'Laptop no enciende', type: 'equipo' }),
  ])
  assert.equal(groups.length, 1)
  assert.deepEqual(groups[0].incidentIds.sort(), ['a', 'b'])
})

test('classifyReport distingue alarma, armario y violento', () => {
  const alarm = classifyReport('Alarma de incendio')
  assert.equal(alarm.type, 'seguridad')
  assert.equal(alarm.priority, 'critical')
  assert.ok(!alarm.reasons.some((reason) => reason.includes('arma ')))

  const closet = classifyReport('Armario sin llave')
  assert.notEqual(closet.priority, 'critical')

  assert.notEqual(classifyReport('Persona violenta').priority, 'low')
  assert.notEqual(classifyReport('Equipo lento').priority, 'critical')
  assert.equal(classifyReport('Sospechoso en el pasillo').type, 'seguridad')
  assert.equal(classifyReport('La red no funciona, laptop sin encender').type, 'equipo')
})

test('suggestDispatch respeta el rol según el tipo de incidencia', () => {
  const staff: StaffCandidate[] = [
    { id: 'guardia', name: 'Guardia', role: 'seguridad', location: { lat: 20.5873, lng: -90.0036 } },
    { id: 'soporte', name: 'Soporte', role: 'ti', location: { lat: 20.588, lng: -90.004 } },
  ]
  const suggestions = suggestDispatch(
    [
      incident('seg', { type: 'seguridad', location: { lat: 20.5873, lng: -90.0036 } }),
      incident('tic', { type: 'equipo', location: { lat: 20.588, lng: -90.004 } }),
    ],
    staff,
    []
  )
  assert.equal(suggestions.length, 2)
  assert.equal(suggestions.find((s) => s.incidentId === 'seg')?.staffId, 'guardia')
  assert.equal(suggestions.find((s) => s.incidentId === 'tic')?.staffId, 'soporte')
})

test('suggestDispatch reparte la carga sin ubicación y sin personal', () => {
  const staff: StaffCandidate[] = [
    { id: 'a', name: 'A', role: 'seguridad' },
    { id: 'b', name: 'B', role: 'seguridad' },
  ]
  const incidents = [
    incident('cargado', { assignedTo: 'a', status: 'asignado' }),
    incident('p1'),
    incident('p2'),
  ]
  const suggestions = suggestDispatch(incidents, staff, [])
  assert.deepEqual(
    suggestions.map((s) => s.staffId).sort(),
    ['a', 'b']
  )
  assert.ok(suggestions.every((s) => s.distanceM === null && s.reason.includes('carga')))
  assert.deepEqual(suggestDispatch(incidents, [], []), [])
})
