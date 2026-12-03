import { distanceMeters, isUsablePoint } from './mapGeo.ts'
import type {
  Classification,
  DispatchSuggestion,
  GeoPoint,
  Incident,
  IncidentGroup,
  IncidentPriority,
  IncidentType,
  PatternSummary,
  RiskLevel,
  RiskZone,
  StaffCandidate,
  Zone,
} from '../types'

const DAY = 86_400_000
const DEFAULT_DISTANCE_M = 3000
const PRIORITY_WEIGHT: Record<IncidentPriority, number> = { critical: 8, high: 4, medium: 2, low: 1 }

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

const recency = (iso: string, now: number, halfLifeDays = 30) =>
  Math.pow(0.5, Math.max(0, (now - new Date(iso).getTime()) / DAY) / halfLifeDays)

function mode<T>(values: T[]): T | null {
  const counts = new Map<T, number>()
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1)
  let best: T | null = null
  let max = 0
  for (const [v, n] of counts) {
    if (n > max) {
      max = n
      best = v
    }
  }
  return best
}

// ---------- 1. Zonas de riesgo / puntos calientes (DBSCAN con decaimiento temporal) ----------
export function detectRiskZones(
  incidents: Incident[],
  opts: { epsM?: number; minPts?: number; now?: number } = {}
): RiskZone[] {
  const eps = opts.epsM ?? 150
  const minPts = opts.minPts ?? 3
  const now = opts.now ?? Date.now()
  const pts = incidents.filter((i) => isUsablePoint(i.location))
  const labels = new Array<number>(pts.length).fill(-2) // -2 sin visitar, -1 ruido

  const neighbors = (i: number) => {
    const out: number[] = []
    for (let j = 0; j < pts.length; j += 1) {
      if (distanceMeters(pts[i].location!, pts[j].location!) <= eps) out.push(j)
    }
    return out
  }

  let cluster = 0
  for (let i = 0; i < pts.length; i += 1) {
    if (labels[i] !== -2) continue
    const n = neighbors(i)
    if (n.length < minPts) {
      labels[i] = -1
      continue
    }
    labels[i] = cluster
    const queue = [...n]
    while (queue.length) {
      const j = queue.pop()!
      if (labels[j] === -1) labels[j] = cluster
      if (labels[j] !== -2) continue
      labels[j] = cluster
      const nn = neighbors(j)
      if (nn.length >= minPts) queue.push(...nn)
    }
    cluster += 1
  }

  const zones: RiskZone[] = []
  for (let c = 0; c < cluster; c += 1) {
    const members = pts.filter((_, idx) => labels[idx] === c)
    const center: GeoPoint = {
      lat: members.reduce((s, m) => s + m.location!.lat, 0) / members.length,
      lng: members.reduce((s, m) => s + m.location!.lng, 0) / members.length,
    }
    const radius = Math.max(...members.map((m) => distanceMeters(center, m.location!))) + 30
    const score = members.reduce((s, m) => s + PRIORITY_WEIGHT[m.priority] * recency(m.createdAt, now), 0)
    const riskLevel: RiskLevel = score >= 20 ? 'critical' : score >= 10 ? 'high' : score >= 5 ? 'medium' : 'low'
    const zoneName = mode(members.map((m) => m.zone).filter((z): z is string => !!z))
    zones.push({
      id: `risk-${c}`,
      label: `${zoneName ?? 'Punto caliente'} · ${members.length} incidencias`,
      zone: zoneName,
      center,
      radiusM: radius,
      incidentCount: members.length,
      riskLevel,
      score: Math.round(score * 10) / 10,
      dominantType: mode(members.map((m) => m.type)) as IncidentType,
      peakHour: mode(members.map((m) => new Date(m.createdAt).getHours())),
    })
  }
  return zones.sort((a, b) => b.score - a.score)
}

// ---------- 1b. Patrones por horario y tipo ----------
export function analyzePatterns(incidents: Incident[], type?: IncidentType): PatternSummary {
  const byHour = new Array<number>(24).fill(0)
  const byWeekday = new Array<number>(7).fill(0)
  const byType: Record<string, number> = {}
  for (const i of incidents) {
    byType[i.type] = (byType[i.type] ?? 0) + 1
    if (type && i.type !== type) continue
    const d = new Date(i.createdAt)
    byHour[d.getHours()] += 1
    byWeekday[d.getDay()] += 1
  }
  const peak = (arr: number[]) => (Math.max(...arr) > 0 ? arr.indexOf(Math.max(...arr)) : null)
  return { byHour, byWeekday, byType, peakHour: peak(byHour), peakWeekday: peak(byWeekday) }
}

// ---------- 2. Agrupación de reportes similares ----------
const STOP = new Set(['de', 'la', 'el', 'en', 'un', 'una', 'y', 'a', 'con', 'sin', 'por', 'que', 'los', 'las', 'del', 'se', 'no'])

const tokens = (i: Incident) =>
  new Set(
    norm(`${i.title} ${i.description ?? ''}`)
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length > 2 && !STOP.has(t))
  )

function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0
  let inter = 0
  a.forEach((t) => {
    if (b.has(t)) inter += 1
  })
  return inter / (a.size + b.size - inter)
}

export function groupSimilarIncidents(
  incidents: Incident[],
  opts: { threshold?: number; windowDays?: number } = {}
): IncidentGroup[] {
  const threshold = opts.threshold ?? 0.35
  const windowMs = (opts.windowDays ?? 7) * DAY
  const open = incidents.filter((i) => i.status !== 'resuelto')
  const tk = new Map(open.map((i) => [i.id, tokens(i)]))
  const parent = new Map<string, string>(open.map((i) => [i.id, i.id]))

  const find = (x: string): string => {
    let root = x
    while (parent.get(root) !== root) root = parent.get(root)!
    let cur = x
    while (cur !== root) {
      const next = parent.get(cur)!
      parent.set(cur, root)
      cur = next
    }
    return root
  }

  for (let a = 0; a < open.length; a += 1) {
    for (let b = a + 1; b < open.length; b += 1) {
      const x = open[a]
      const y = open[b]
      if (x.type !== y.type) continue
      const sameZone = !!x.zoneId && x.zoneId === y.zoneId
      const near =
        isUsablePoint(x.location) && isUsablePoint(y.location) && distanceMeters(x.location, y.location) <= 80
      if (!sameZone && !near) continue
      if (Math.abs(new Date(x.createdAt).getTime() - new Date(y.createdAt).getTime()) > windowMs) continue
      if (jaccard(tk.get(x.id)!, tk.get(y.id)!) >= threshold) parent.set(find(x.id), find(y.id))
    }
  }

  const buckets = new Map<string, Incident[]>()
  for (const i of open) {
    const root = find(i.id)
    const list = buckets.get(root) ?? []
    list.push(i)
    buckets.set(root, list)
  }

  return [...buckets.values()]
    .filter((g) => g.length > 1)
    .map((g) => ({
      id: `grp-${g[0].id}`,
      zoneId: g[0].zoneId,
      zone: g[0].zone,
      type: g[0].type,
      incidentIds: g.map((i) => i.id),
      sampleTitle: g[0].title,
    }))
    .sort((a, b) => b.incidentIds.length - a.incidentIds.length)
}

// ---------- 3. Clasificación y priorización automática ----------
const SEGURIDAD = ['robo', 'asalto', 'pelea', 'agresion', 'sospechos', 'arma ', 'armas ', 'acoso', 'intruso', 'vandal', 'incendio', 'humo', 'herido', 'droga', 'alarma', 'amenaza', 'disparo', 'persona extrana', 'emergencia', 'desmayo']
const EQUIPO = ['computadora', 'laptop', 'red ', 'internet', 'wifi', 'proyector', 'impresora', 'servidor', 'sistema ', 'software', 'cable', 'monitor', 'teclado', 'mouse', 'router', 'switch', 'pantalla', 'no enciende', 'contrasena', 'correo', 'camara ']
const CRITICAL = ['arma ', 'armas ', 'disparo', 'incendio', 'fuego', 'herido', 'sangre', 'secuestro', 'bomba', 'agresion sexual', 'desmayo', 'inconsciente']
const HIGH = ['robo', 'asalto', 'pelea', 'agresion', 'intruso', 'acoso', 'amenaza', 'servidor', 'sin internet', 'red caida', 'humo', 'urgente']
const LOW = ['mouse', 'teclado', 'cable', 'mejora', 'solicitud', 'cambio de', 'lento ']

const escapeRx = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function classifyReport(title: string, description = ''): Classification {
  const text = ` ${norm(`${title} ${description}`)} `
  const hit = (list: string[]) =>
    list.filter((keyword) => {
      const wholeWord = keyword.endsWith(' ')
      const term = escapeRx(keyword.trim())
      return new RegExp(`\\b${term}${wholeWord ? '\\b' : ''}`, 'i').test(text)
    })
  const sec = hit(SEGURIDAD)
  const eq = hit(EQUIPO)
  const type: IncidentType = eq.length > sec.length ? 'equipo' : 'seguridad'
  const reasons: string[] = []
  const crit = hit(CRITICAL)
  const high = hit(HIGH)
  const low = hit(LOW)

  let priority: IncidentPriority = 'medium'
  if (crit.length) {
    priority = 'critical'
    reasons.push(`Palabras críticas: ${crit.map((k) => k.trim()).join(', ')}`)
  } else if (high.length) {
    priority = 'high'
    reasons.push(`Indicadores de urgencia: ${high.join(', ')}`)
  } else if (low.length && !sec.length) {
    priority = 'low'
    reasons.push(`Asunto menor: ${low.map((k) => k.trim()).join(', ')}`)
  }
  if (sec.length || eq.length) {
    reasons.push(`Tipo por: ${(type === 'seguridad' ? sec : eq).map((k) => k.trim()).join(', ')}`)
  }

  const total = sec.length + eq.length
  const confidence = total === 0 ? 0.3 : Math.min(0.95, 0.5 + 0.15 * Math.abs(sec.length - eq.length) + 0.1 * total)
  return { type, priority, confidence: Math.round(confidence * 100) / 100, reasons }
}

// ---------- 4. Quién atiende primero ----------
export function urgencyScore(i: Incident, now = Date.now(), groupSize = 1): number {
  const ageH = Math.min(48, (now - new Date(i.createdAt).getTime()) / 3_600_000)
  return PRIORITY_WEIGHT[i.priority] * 10 + ageH * 0.5 + (groupSize - 1) * 3
}

// Valores reales del enum profiles.role: superadmin | admin | seguridad | ti | usuario.
const ROLE_RX: Record<IncidentType, RegExp> = {
  seguridad: /^seguridad$/i,
  equipo: /^ti$/i,
}

export function suggestDispatch(
  incidents: Incident[],
  staff: StaffCandidate[],
  zones: Zone[],
  groups: IncidentGroup[] = [],
  now = Date.now()
): DispatchSuggestion[] {
  const zoneLoc = new Map(zones.map((z) => [z.id, z.location]))
  const groupSize = new Map<string, number>()
  groups.forEach((g) => g.incidentIds.forEach((id) => groupSize.set(id, g.incidentIds.length)))

  const load = new Map<string, number>()
  incidents.forEach((i) => {
    if (i.assignedTo && i.status !== 'resuelto') load.set(i.assignedTo, (load.get(i.assignedTo) ?? 0) + 1)
  })

  const pending = incidents
    .filter((i) => i.status === 'reportado' && !i.assignedTo)
    .map((i) => ({ i, u: urgencyScore(i, now, groupSize.get(i.id) ?? 1) }))
    .sort((a, b) => b.u - a.u)

  const out: DispatchSuggestion[] = []
  for (const { i, u } of pending) {
    const candidates = staff.filter((s) => ROLE_RX[i.type].test(s.role))
    let best: { s: StaffCandidate; cost: number; dist: number | null } | null = null
    for (const s of candidates) {
      const pos = s.location ?? (s.zoneId ? zoneLoc.get(s.zoneId) : null)
      const dist = isUsablePoint(i.location) && isUsablePoint(pos) ? distanceMeters(pos, i.location) : null
      const cost = (dist ?? DEFAULT_DISTANCE_M) / 100 + (load.get(s.id) ?? 0) * 15
      if (!best || cost < best.cost) best = { s, cost, dist }
    }
    if (!best) continue
    const previousLoad = load.get(best.s.id) ?? 0
    load.set(best.s.id, previousLoad + 1) // reparto equilibrado
    out.push({
      incidentId: i.id,
      staffId: best.s.id,
      staffName: best.s.name,
      distanceM: best.dist === null ? null : Math.round(best.dist),
      etaMin: best.dist === null ? null : Math.max(1, Math.round(best.dist / 75)),
      urgency: Math.round(u),
      reason:
        best.dist === null
          ? 'Menor carga de trabajo (sin ubicación disponible)'
          : `A ${Math.round(best.dist)} m, ${previousLoad} caso(s) abiertos`,
    })
  }
  return out
}