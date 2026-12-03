<script setup lang="ts">
import type { Incident } from '@backend/types'
import { STATUS_LABELS } from '@/composables/useIncidentQueue'

const emit = defineEmits<{
  select: [incident: Incident]
}>()

const typeLabels: Record<string, string> = {
  seguridad: 'Seguridad',
  equipo: 'Equipo',
}

defineProps<{
  incidents: Incident[]
}>()

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString('es-ES', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

</script>

<template>
  <div class="card table-wrap">
    <table class="table">
      <thead>
        <tr>
          <th>Incidencia</th>
          <th>Prioridad</th>
          <th>Estado</th>
          <th>Zona</th>
          <th>Reportada</th>
          <th>Actualizado</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="incident in incidents" :key="incident.id" @click="emit('select', incident)">
          <td class="table__title">
            <strong>{{ incident.title }}</strong>
            <span class="text-muted">{{ incident.code }} · {{ typeLabels[incident.type] }}</span>
          </td>
          <td><span class="badge" :class="`priority--${incident.priority}`">{{ incident.priority }}</span></td>
          <td>
            <span class="badge" :class="`status--${incident.status}`">
              {{ STATUS_LABELS[incident.status] }}
            </span>
          </td>
          <td>{{ incident.zone ?? '—' }}</td>
          <td class="text-muted">{{ formatDate(incident.createdAt) }}</td>
          <td class="text-muted">{{ formatDate(incident.updatedAt) }}</td>
          <td>
            <span v-if="incident.assignedToName" class="text-muted table__assignee">→ {{ incident.assignedToName }}</span>
          </td>
        </tr>
        <tr v-if="incidents.length === 0">
          <td colspan="7" class="text-muted table__empty">No hay incidencias que coincidan con el filtro.</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.table-wrap {
  overflow-x: auto;
  padding: 4px;
}

.table {
  width: 100%;
  border-collapse: collapse;
  font-size: 14px;
}

.table th,
.table td {
  padding: 12px 14px;
  text-align: left;
  border-bottom: 1px solid var(--border);
  white-space: nowrap;
}

.table th {
  color: var(--text-muted);
  font-size: 12px;
  text-transform: uppercase;
  letter-spacing: 0.4px;
}

.table tbody tr {
  cursor: pointer;
  transition: background 0.12s;
}

.table tbody tr:hover {
  background: rgba(47, 224, 234, 0.05);
}

.table__title {
  display: flex;
  flex-direction: column;
  white-space: normal;
}

.table__title span {
  font-size: 12px;
}

.table__assignee {
  font-size: 12px;
}

.table__empty {
  text-align: center;
  padding: 40px 0;
}
</style>