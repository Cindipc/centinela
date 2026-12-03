import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import {
  getIncidents,
  getIncidentsByType,
  createIncident,
  updateIncident,
  deleteIncident,
} from '@backend/api/incidentsApi'
import { getZones, getStaff } from '@backend/api/zonesApi'
import { subscribeToIncidents } from '@backend/api/realtimeChannels'
import { useAuthStore } from './auth'
import type { Incident, IncidentInput, IncidentType, Zone, Profile } from '@backend/types'

export const useIncidentsStore = defineStore('incidents', () => {
  const incidents = ref<Incident[]>([])
  const zones = ref<Zone[]>([])
  const staff = ref<Profile[]>([])
  const loading = ref(false)
  const filter = ref<{ status?: string; priority?: string; type?: string; zone?: string }>({})

  const filteredIncidents = computed(() =>
    incidents.value.filter(
      (i) =>
        (!filter.value.status || i.status === filter.value.status) &&
        (!filter.value.priority || i.priority === filter.value.priority) &&
        (!filter.value.type || i.type === filter.value.type) &&
        (!filter.value.zone || i.zone === filter.value.zone)
    )
  )

  const openCount = computed(
    () => incidents.value.filter((i) => i.status !== 'resuelto').length
  )

  /** Reportes hechos por la persona conectada (RLS ya limita al rol usuario a los suyos). */
  const myIncidents = computed(() => {
    const auth = useAuthStore()
    const uid = auth.user?.id
    if (!uid) return []
    return incidents.value.filter((i) => i.reportedBy === uid)
  })

  /** Cola de trabajo de un tipo concreto: 'seguridad' (vigilancia) o 'equipo' (TI). */
  function byType(type: IncidentType): Incident[] {
    return incidents.value.filter((i) => i.type === type)
  }

  const realtimeListeners = new Set<(incident: Incident) => void>()
  let unsubscribe: (() => void) | null = null
  let activeScope: string | null | undefined
  let requestGeneration = 0
  let realtimeGeneration = 0

  function resolveScope(requestedOrganizationId?: string | null): string | null {
    const auth = useAuthStore()
    if (auth.role === 'superadmin') return requestedOrganizationId ?? null
    return auth.context?.organizationId ?? auth.user?.organizationId ?? null
  }

  function prepareScope(scope: string | null) {
    if (activeScope === scope) return
    requestGeneration += 1
    realtimeGeneration += 1
    unsubscribe?.()
    unsubscribe = null
    realtimeListeners.clear()
    incidents.value = []
    zones.value = []
    staff.value = []
    activeScope = scope
  }

  /** Realtime compartido: cada vista registra su propio callback y puede darse de baja. */
  function listenRealtime(
    onInsert?: (incident: Incident) => void,
    requestedOrganizationId?: string | null
  ): () => void {
    const organizationId = resolveScope(requestedOrganizationId)
    prepareScope(organizationId)
    const listener = onInsert ?? (() => {})
    realtimeListeners.add(listener)
    if (!unsubscribe) {
      realtimeGeneration += 1
      unsubscribe = subscribeToIncidents(
        (incident) => {
          const index = incidents.value.findIndex((i) => i.id === incident.id)
          if (index === -1) incidents.value.unshift(incident)
          else incidents.value[index] = incident
          realtimeListeners.forEach((callback) => callback(incident))
        },
        (incident) => {
          const index = incidents.value.findIndex((i) => i.id === incident.id)
          if (index !== -1) incidents.value[index] = incident
        },
        organizationId
      )
    }
    const subscriptionGeneration = realtimeGeneration
    return () => {
      realtimeListeners.delete(listener)
      if (
        realtimeListeners.size === 0 &&
        unsubscribe &&
        realtimeGeneration === subscriptionGeneration
      ) {
        unsubscribe()
        unsubscribe = null
      }
    }
  }

  async function fetchIncidents(sinceDays = 180, requestedOrganizationId?: string | null) {
    const organizationId = resolveScope(requestedOrganizationId)
    prepareScope(organizationId)
    const generation = requestGeneration
    loading.value = true
    try {
      const result = await getIncidents(organizationId, sinceDays)
      if (generation === requestGeneration) incidents.value = result
    } finally {
      if (generation === requestGeneration) loading.value = false
    }
  }

  /** Carga solo la capa de un tipo (cola de seguridad o de TI). */
  async function fetchIncidentsByType(type: IncidentType, requestedOrganizationId?: string | null) {
    const organizationId = resolveScope(requestedOrganizationId)
    prepareScope(organizationId)
    const generation = requestGeneration
    loading.value = true
    try {
      const result = await getIncidentsByType(type, organizationId)
      if (generation === requestGeneration) incidents.value = result
    } finally {
      if (generation === requestGeneration) loading.value = false
    }
  }

  async function fetchReferences(requestedOrganizationId?: string | null) {
    const organizationId = resolveScope(requestedOrganizationId)
    prepareScope(organizationId)
    const generation = requestGeneration
    const [zonesData, staffData] = await Promise.all([
      getZones(organizationId),
      getStaff(organizationId),
    ])
    if (generation === requestGeneration) {
      zones.value = zonesData
      staff.value = staffData
    }
  }

  async function addIncident(input: IncidentInput) {
    const auth = useAuthStore()
    if (auth.isLicenseReadOnly) {
      throw new Error('La licencia no está activa. La universidad está en modo de solo lectura.')
    }
    const created = await createIncident(input, {
      id: auth.user?.id ?? '',
      name: auth.user?.name ?? '',
    })
    const index = incidents.value.findIndex((i) => i.id === created.id)
    if (index === -1) incidents.value.unshift(created)
    else incidents.value[index] = created
    return created
  }

  async function update(id: string, patch: Partial<Incident>) {
    if (useAuthStore().isLicenseReadOnly) {
      throw new Error('La licencia no está activa. La universidad está en modo de solo lectura.')
    }
    const updated = await updateIncident(id, patch)
    const index = incidents.value.findIndex((i) => i.id === id)
    if (index !== -1) incidents.value[index] = updated
    return updated
  }

  async function remove(id: string) {
    if (useAuthStore().isLicenseReadOnly) {
      throw new Error('La licencia no está activa. La universidad está en modo de solo lectura.')
    }
    await deleteIncident(id)
    incidents.value = incidents.value.filter((i) => i.id !== id)
  }

  function clearSession() {
    requestGeneration += 1
    realtimeGeneration += 1
    unsubscribe?.()
    unsubscribe = null
    realtimeListeners.clear()
    incidents.value = []
    zones.value = []
    staff.value = []
    activeScope = undefined
    loading.value = false
    filter.value = {}
  }

  return {
    incidents,
    zones,
    staff,
    loading,
    filter,
    filteredIncidents,
    openCount,
    myIncidents,
    byType,
    fetchIncidents,
    fetchIncidentsByType,
    fetchReferences,
    listenRealtime,
    addIncident,
    update,
    remove,
    clearSession,
  }
})