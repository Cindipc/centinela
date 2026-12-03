<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { getIncidentHistory } from '@backend/api/incidentsApi'
import { STATUS_LABELS } from '@/composables/useIncidentQueue'
import type { IncidentHistoryEntry } from '@backend/types'

const props = defineProps<{
  incidentId: string
  refreshKey?: string | number | null
}>()

const entries = ref<IncidentHistoryEntry[]>([])
const loading = ref(false)
const error = ref<string | null>(null)
let requestId = 0

async function load() {
  const current = ++requestId
  loading.value = true
  error.value = null
  try {
    const result = await getIncidentHistory(props.incidentId)
    if (current === requestId) entries.value = result
  } catch (cause) {
    if (current === requestId) {
      error.value = cause instanceof Error ? cause.message : 'No se pudo cargar el historial.'
    }
  } finally {
    if (current === requestId) loading.value = false
  }
}

onMounted(load)

watch(() => [props.incidentId, props.refreshKey], load)

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString('es-ES', {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}
</script>

<template>
  <section class="card history" aria-label="Historial de estados">
    <header class="history__head">
      <h3 class="history__title">Historial de estados</h3>
      <span class="text-muted history__count">{{ entries.length }} cambio(s)</span>
    </header>

    <p v-if="loading" class="text-muted history__hint">Cargando historial...</p>
    <p v-else-if="error" class="history__error" role="alert">{{ error }}</p>
    <p v-else-if="entries.length === 0" class="text-muted history__hint">
      Todavía no hay cambios de estado registrados.
    </p>

    <ol v-else class="history__list">
      <li v-for="entry in entries" :key="entry.id" class="history__item">
        <span class="history__dot" :class="`status--${entry.toStatus}`"></span>
        <div class="history__body">
          <div class="history__row">
            <span class="badge" :class="`status--${entry.toStatus}`">
              {{ STATUS_LABELS[entry.toStatus] }}
            </span>
            <span class="text-muted history__date">{{ formatDate(entry.createdAt) }}</span>
          </div>
          <p class="text-muted history__meta">
            <template v-if="entry.fromStatus">
              Cambió de {{ STATUS_LABELS[entry.fromStatus] }} a {{ STATUS_LABELS[entry.toStatus] }}
            </template>
            <template v-else>Estado inicial del reporte</template>
            <template v-if="entry.changedByName"> · por {{ entry.changedByName }}</template>
            <template v-if="entry.assignedToName"> · Responsable: {{ entry.assignedToName }}</template>
          </p>
          <p v-if="entry.note" class="history__note">{{ entry.note }}</p>
        </div>
      </li>
    </ol>
  </section>
</template>

<style scoped>
.history {
  padding: 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.history__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}

.history__title {
  margin: 0;
  font-size: 15px;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: var(--text-muted);
}

.history__count {
  font-size: 12px;
}

.history__hint {
  margin: 0;
  font-size: 13px;
}

.history__error {
  margin: 0;
  color: var(--danger);
  font-size: 13px;
}

.history__list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0;
}

.history__item {
  position: relative;
  display: grid;
  grid-template-columns: 18px 1fr;
  gap: 12px;
  padding-bottom: 16px;
}

.history__item:not(:last-child)::before {
  content: '';
  position: absolute;
  left: 8px;
  top: 18px;
  bottom: 0;
  width: 1px;
  background: var(--border);
}

.history__dot {
  width: 12px;
  height: 12px;
  margin: 4px 0 0 3px;
  border-radius: 50%;
  border: 1px solid currentColor;
  background: var(--bg-card);
}

.history__body {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.history__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.history__date {
  font-size: 12px;
}

.history__meta {
  margin: 0;
  font-size: 12px;
}

.history__note {
  margin: 2px 0 0;
  font-size: 13px;
  white-space: pre-wrap;
}
</style>
