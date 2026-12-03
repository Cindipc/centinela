<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import StatsCard from '@/components/dashboard/StatsCard.vue'
import { getOrgResults, getPlatformStats } from '@backend/api/superadminApi'
import type { OrganizationResult, PlatformStats } from '@backend/types'

type Period = '7' | '30' | '90' | 'custom'
type SortKey = 'organizationName' | 'userCount' | 'incidentsTotal' | 'incidentsOpen' | 'criticalOpen'

const stats = ref<PlatformStats | null>(null)
const results = ref<OrganizationResult[]>([])
const loading = ref(true)
const error = ref<string | null>(null)
const period = ref<Period>('30')
const customFrom = ref(new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10))
const customTo = ref(new Date().toISOString().slice(0, 10))
const sortKey = ref<SortKey>('organizationName')
const sortDescending = ref(false)

const dates = computed(() => {
  const to = new Date().toISOString().slice(0, 10)
  if (period.value === 'custom') return { from: customFrom.value, to: customTo.value }
  const from = new Date(Date.now() - Number(period.value) * 86_400_000).toISOString().slice(0, 10)
  return { from, to }
})

const sortedResults = computed(() =>
  [...results.value].sort((a, b) => {
    const left = a[sortKey.value]
    const right = b[sortKey.value]
    const comparison =
      typeof left === 'number' && typeof right === 'number'
        ? left - right
        : String(left ?? '').localeCompare(String(right ?? ''), 'es')
    return sortDescending.value ? -comparison : comparison
  })
)

onMounted(load)

async function load() {
  loading.value = true
  error.value = null
  try {
    if (dates.value.from > dates.value.to) {
      throw new Error('El inicio del periodo debe ser anterior al fin.')
    }
    const [platformStats, orgResults] = await Promise.all([
      getPlatformStats(),
      getOrgResults(dates.value.from, dates.value.to),
    ])
    stats.value = platformStats
    results.value = orgResults
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'No se pudo cargar el panel global.'
  } finally {
    loading.value = false
  }
}

function sortBy(key: SortKey) {
  if (sortKey.value === key) sortDescending.value = !sortDescending.value
  else {
    sortKey.value = key
    sortDescending.value = false
  }
}

function statusTone(value: string): string {
  if (value === 'activa') return 'ok'
  if (value === 'pendiente') return 'warning'
  return 'danger'
}

function responseTime(minutes: number | null): string {
  if (minutes === null) return '—'
  return `${Math.round(minutes)} min`
}

function lastActivity(value: string | null): string {
  return value ? new Date(value).toLocaleString('es-ES') : 'Sin actividad'
}
</script>

<template>
  <div class="global">
    <header class="page-header">
      <div>
        <h1>Panel global</h1>
        <p class="text-muted">Universidades, licencias y actividad de toda la plataforma.</p>
      </div>
      <div class="page-header__actions">
        <router-link class="btn btn--ghost" to="/superadmin/universidades">Universidades</router-link>
        <router-link class="btn btn--ghost" to="/auditoria">Auditoría</router-link>
      </div>
    </header>

    <p v-if="error" class="global__error">{{ error }}</p>
    <p v-else-if="loading" class="text-muted">Cargando información global...</p>

    <template v-if="stats">
      <section class="stats-grid">
        <StatsCard label="Universidades" :value="stats.organizations" tone="info" />
        <StatsCard label="Universidades activas" :value="stats.organizationsActive" tone="success" />
        <StatsCard label="Licencias activas" :value="stats.licensesActive" tone="success" />
        <StatsCard label="Licencias vencidas" :value="stats.licensesExpired" tone="danger" />
        <StatsCard label="Licencias suspendidas" :value="stats.licensesSuspended" tone="danger" />
        <StatsCard label="Licencias pendientes" :value="stats.licensesPending" tone="warning" />
        <StatsCard label="Administradores" :value="stats.admins" tone="info" />
        <StatsCard label="Usuarios" :value="stats.users" tone="info" />
        <StatsCard label="Incidencias abiertas" :value="stats.openIncidents" tone="warning" />
        <StatsCard label="Alertas de pánico" :value="stats.panicAlertsActive" tone="danger" />
      </section>

      <section class="card global__table-card">
        <header class="global__results-header">
          <div>
            <h2>Resultados por universidad</h2>
            <p class="text-muted">Actividad del {{ dates.from }} al {{ dates.to }}.</p>
          </div>
          <div class="global__filters" aria-label="Periodo de resultados">
            <label>
              <span>Periodo</span>
              <select v-model="period" @change="period !== 'custom' && load()">
                <option value="7">7 días</option>
                <option value="30">30 días</option>
                <option value="90">90 días</option>
                <option value="custom">Personalizado</option>
              </select>
            </label>
            <template v-if="period === 'custom'">
              <label>
                <span>Desde</span>
                <input v-model="customFrom" type="date" />
              </label>
              <label>
                <span>Hasta</span>
                <input v-model="customTo" type="date" />
              </label>
              <button class="btn btn--ghost btn--small" type="button" :disabled="loading" @click="load">
                Aplicar
              </button>
            </template>
          </div>
        </header>
        <div class="global__table-wrap">
          <table class="global__table">
            <thead>
              <tr>
                <th><button type="button" @click="sortBy('organizationName')">Universidad</button></th>
                <th>Administrador</th>
                <th>Estado de universidad</th>
                <th>Licencia</th>
                <th>Plan / vigencia</th>
                <th><button type="button" @click="sortBy('userCount')">Usuarios / cupo</button></th>
                <th><button type="button" @click="sortBy('incidentsTotal')">Incidencias</button></th>
                <th><button type="button" @click="sortBy('incidentsOpen')">Abiertas</button></th>
                <th><button type="button" @click="sortBy('criticalOpen')">Críticas</button></th>
                <th>Respuesta media</th>
                <th>Última actividad</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="org in sortedResults" :key="org.organizationId">
                <td><router-link :to="`/superadmin/universidad/${org.organizationId}`">{{ org.organizationName }}</router-link></td>
                <td>
                  {{ org.adminName ?? 'Sin administrador' }}
                  <div class="text-muted global__slug">{{ org.adminEmail ?? '' }}</div>
                </td>
                <td>
                  <span class="badge" :class="`badge--${statusTone(org.organizationStatus)}`">
                    {{ org.organizationStatus }}
                  </span>
                </td>
                <td>
                  <span class="badge" :class="`badge--${statusTone(org.licenseStatus)}`">
                    {{ org.licenseStatus }}
                  </span>
                </td>
                <td>{{ org.plan ?? '—' }} · {{ org.endDate ?? 'sin fecha' }}</td>
                <td>{{ org.userCount }} / {{ org.maxUsers ?? '—' }}</td>
                <td>{{ org.incidentsTotal }}</td>
                <td>{{ org.incidentsOpen }}</td>
                <td>{{ org.criticalOpen }}</td>
                <td>{{ responseTime(org.avgResponseMinutes) }}</td>
                <td>{{ lastActivity(org.lastActivity) }}</td>
              </tr>
              <tr v-if="!loading && sortedResults.length === 0">
                <td colspan="11" class="text-muted">No hay resultados para este periodo.</td>
              </tr>
              <tr v-if="loading">
                <td colspan="11" class="text-muted">Cargando resultados...</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.global {
  display: flex;
  flex-direction: column;
  gap: 20px;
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

.page-header__actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.global__error {
  color: var(--danger);
}

.global__table-card {
  padding: 18px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.global__table-card h2 {
  margin: 0;
  font-size: 15px;
  letter-spacing: 0.5px;
  text-transform: uppercase;
  color: var(--text-muted);
}

.global__results-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 16px;
  flex-wrap: wrap;
}

.global__results-header p {
  margin: 4px 0 0;
  font-size: 13px;
}

.global__filters {
  display: flex;
  align-items: flex-end;
  gap: 10px;
  flex-wrap: wrap;
}

.global__filters label {
  display: grid;
  gap: 4px;
  font-size: 11px;
  color: var(--text-muted);
}

.global__filters input,
.global__filters select {
  padding: 7px 9px;
  border: 1px solid var(--input-border);
  border-radius: 8px;
  background: var(--input-bg);
  color: var(--text);
}

.global__table-wrap {
  overflow-x: auto;
}

.global__table {
  width: 100%;
  border-collapse: collapse;
  font-size: 14px;
}

.global__table th,
.global__table td {
  padding: 10px 12px;
  border-bottom: 1px solid var(--border);
  text-align: left;
  white-space: nowrap;
}

.global__table th {
  color: var(--text-muted);
  font-size: 12px;
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.global__table th button {
  padding: 0;
  border: 0;
  color: inherit;
  background: transparent;
  font: inherit;
  text-transform: inherit;
  cursor: pointer;
}

.global__slug {
  font-size: 12px;
  margin-top: 2px;
}

.badge--ok {
  color: var(--success);
  border-color: rgba(85, 224, 176, 0.4);
}

.badge--warning {
  color: var(--warning);
  border-color: rgba(245, 194, 107, 0.4);
}

.badge--danger {
  color: var(--danger);
  border-color: rgba(255, 122, 136, 0.4);
}
</style>
