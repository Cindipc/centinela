<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import MapCanvas from '@/components/map/MapCanvas.vue'
import { DEFAULT_LAYER_VISIBILITY } from '@backend/config/map'
import { getOrganizations, getOrganizationDetails } from '@backend/api/superadminApi'
import { subscribeToIncidents } from '@backend/api/realtimeChannels'
import type { Equipment, Incident, Organization, PanicAlert, Profile, Zone } from '@backend/types'

type Tab = 'resumen' | 'usuarios' | 'incidencias' | 'mapa' | 'equipos' | 'zonas'

const route = useRoute()
const router = useRouter()
const organizations = ref<Organization[]>([])
const organization = ref<Organization | null>(null)
const users = ref<Profile[]>([])
const incidents = ref<Incident[]>([])
const equipment = ref<Equipment[]>([])
const zones = ref<Zone[]>([])
const panics = ref<PanicAlert[]>([])
const tab = ref<Tab>('resumen')
const loading = ref(true)
const error = ref<string | null>(null)
const visibility = ref({ ...DEFAULT_LAYER_VISIBILITY })
let stopRealtime: (() => void) | null = null
let loadGeneration = 0

const organizationId = () => String(route.params.organizationId ?? '')

onMounted(async () => {
  try {
    organizations.value = await getOrganizations()
    await loadOrganization()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'No se pudo cargar la universidad.'
    loading.value = false
  }
})

watch(() => route.params.organizationId, () => {
  void loadOrganization()
})

onBeforeUnmount(() => stopRealtime?.())

async function loadOrganization() {
  const id = organizationId()
  if (!id) {
    error.value = 'Selecciona una universidad para ver su detalle.'
    return
  }
  const generation = ++loadGeneration
  stopRealtime?.()
  stopRealtime = null
  loading.value = true
  error.value = null
  try {
    const data = await getOrganizationDetails(id)
    if (generation !== loadGeneration) return
    organization.value = data.organization
    users.value = data.users
    incidents.value = data.incidents
    equipment.value = data.equipment
    zones.value = data.zones
    panics.value = data.panics
    if (!data.organization) {
      error.value = 'No se encontró la universidad seleccionada.'
      return
    }

    stopRealtime = subscribeToIncidents(
      (incident) => upsertIncident(incident),
      (incident) => upsertIncident(incident),
      id
    )
  } catch (cause) {
    if (generation === loadGeneration) {
      error.value = cause instanceof Error ? cause.message : 'No se pudo cargar el detalle.'
    }
  } finally {
    if (generation === loadGeneration) loading.value = false
  }
}

function upsertIncident(incident: Incident) {
  if (incident.organizationId !== organizationId()) return
  const index = incidents.value.findIndex((item) => item.id === incident.id)
  if (index < 0) incidents.value.unshift(incident)
  else incidents.value[index] = incident
}

function selectOrganization(id: string) {
  if (id) void router.push(`/superadmin/universidad/${id}`)
}

function formatDate(value: string) {
  return new Date(value).toLocaleString('es-ES')
}
</script>

<template>
  <div class="organization-detail">
    <header class="page-header">
      <div>
        <h1>Detalle de universidad</h1>
        <p class="text-muted">Estás viendo la universidad {{ organization?.name ?? '' }} (solo lectura).</p>
      </div>
      <label class="organization-detail__selector">
        <span>Universidad</span>
        <select :value="organizationId()" @change="selectOrganization(($event.target as HTMLSelectElement).value)">
          <option value="" disabled>Selecciona una universidad</option>
          <option v-for="item in organizations" :key="item.id" :value="item.id">{{ item.name }}</option>
        </select>
      </label>
    </header>

    <p v-if="error" class="organization-detail__error" role="alert">{{ error }}</p>
    <p v-if="loading" class="text-muted">Cargando datos de esta universidad...</p>

    <nav class="organization-detail__tabs" aria-label="Secciones de la universidad">
      <button
        v-for="item in (['resumen', 'usuarios', 'incidencias', 'mapa', 'equipos', 'zonas'] as Tab[])"
        :key="item"
        type="button"
        :aria-current="tab === item ? 'page' : undefined"
        :class="{ 'organization-detail__tab--active': tab === item }"
        @click="tab = item"
      >
        {{ item }}
      </button>
    </nav>

    <section v-if="tab === 'resumen' && organization" class="organization-detail__summary">
      <article class="card">
        <h2>{{ organization.name }}</h2>
        <p>{{ organization.address ?? 'Sin dirección registrada' }}</p>
        <p>Estado: <strong>{{ organization.status }}</strong></p>
        <p v-if="organization.centerLat !== null && organization.centerLng !== null">
          Centro: {{ organization.centerLat }}, {{ organization.centerLng }}
        </p>
      </article>
      <article class="card">
        <h2>Actividad</h2>
        <p>Usuarios: {{ users.length }}</p>
        <p>Incidencias: {{ incidents.length }}</p>
        <p>Equipos: {{ equipment.length }}</p>
        <p>Zonas: {{ zones.length }}</p>
        <p>Alertas de pánico activas: {{ panics.filter((alert) => alert.status === 'activo').length }}</p>
      </article>
    </section>

    <section v-else-if="tab === 'usuarios'" class="card organization-detail__table">
      <h2>Usuarios</h2>
      <table>
        <thead><tr><th>Nombre</th><th>Rol</th><th>Departamento</th><th>Zona</th></tr></thead>
        <tbody>
          <tr v-for="user in users" :key="user.id">
            <td>{{ user.name }}</td><td>{{ user.role }}</td>
            <td>{{ user.departmentId ?? '—' }}</td><td>{{ user.zoneId ?? '—' }}</td>
          </tr>
          <tr v-if="!users.length"><td colspan="4">No hay usuarios.</td></tr>
        </tbody>
      </table>
    </section>

    <section v-else-if="tab === 'incidencias'" class="card organization-detail__table">
      <h2>Incidencias</h2>
      <table>
        <thead><tr><th>Código</th><th>Incidencia</th><th>Estado</th><th>Prioridad</th><th>Fecha</th></tr></thead>
        <tbody>
          <tr v-for="incident in incidents" :key="incident.id">
            <td>{{ incident.code }}</td><td>{{ incident.title }}</td><td>{{ incident.status }}</td>
            <td>{{ incident.priority }}</td><td>{{ formatDate(incident.createdAt) }}</td>
          </tr>
          <tr v-if="!incidents.length"><td colspan="5">No hay incidencias.</td></tr>
        </tbody>
      </table>
    </section>

    <MapCanvas
      v-else-if="tab === 'mapa' && organization"
      class="organization-detail__map"
      :incidents="incidents"
      :zones="zones"
      :panics="panics"
      :satellite="false"
      :visibility="visibility"
      :picking="false"
      :zone-editing="false"
      :center="organization.centerLat === null || organization.centerLng === null
        ? null
        : { lat: organization.centerLat, lng: organization.centerLng }"
    />

    <section v-else-if="tab === 'equipos'" class="card organization-detail__table">
      <h2>Equipos</h2>
      <table>
        <thead><tr><th>Equipo</th><th>Categoría</th><th>Estado</th><th>Serie</th></tr></thead>
        <tbody>
          <tr v-for="item in equipment" :key="item.id">
            <td>{{ item.name }}</td><td>{{ item.category }}</td><td>{{ item.status }}</td><td>{{ item.serialNumber ?? '—' }}</td>
          </tr>
          <tr v-if="!equipment.length"><td colspan="4">No hay equipos.</td></tr>
        </tbody>
      </table>
    </section>

    <section v-else-if="tab === 'zonas'" class="card organization-detail__table">
      <h2>Zonas</h2>
      <table>
        <thead><tr><th>Zona</th><th>Edificio</th><th>Ubicación</th></tr></thead>
        <tbody>
          <tr v-for="zone in zones" :key="zone.id">
            <td>{{ zone.name }}</td><td>{{ zone.building ?? '—' }}</td>
            <td>{{ zone.location ? `${zone.location.lat}, ${zone.location.lng}` : '—' }}</td>
          </tr>
          <tr v-if="!zones.length"><td colspan="3">No hay zonas.</td></tr>
        </tbody>
      </table>
    </section>
  </div>
</template>

<style scoped>
.organization-detail {
  display: grid;
  gap: 16px;
}

.page-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}

.page-header h1 {
  margin: 0;
  font-size: 24px;
}

.organization-detail__selector {
  display: grid;
  gap: 5px;
  color: var(--text-muted);
  font-size: 12px;
}

.organization-detail__selector select {
  min-width: 240px;
  padding: 9px 10px;
  border: 1px solid var(--input-border);
  border-radius: 8px;
  background: var(--input-bg);
  color: var(--text);
}

.organization-detail__tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.organization-detail__tabs button {
  padding: 8px 12px;
  border: 1px solid var(--border);
  border-radius: 8px;
  color: var(--text-muted);
  background: var(--panel);
  text-transform: capitalize;
}

.organization-detail__tabs .organization-detail__tab--active {
  color: var(--accent);
  border-color: var(--accent);
}

.organization-detail__summary {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 12px;
}

.organization-detail__summary article {
  padding: 16px;
}

.organization-detail__summary h2,
.organization-detail__table h2 {
  margin-top: 0;
}

.organization-detail__table {
  overflow: auto;
  padding: 16px;
}

.organization-detail__table table {
  width: 100%;
  border-collapse: collapse;
}

.organization-detail__table th,
.organization-detail__table td {
  padding: 9px 10px;
  border-bottom: 1px solid var(--border);
  text-align: left;
}

.organization-detail__map {
  min-height: 480px;
}

.organization-detail__error {
  color: var(--danger);
}
</style>
