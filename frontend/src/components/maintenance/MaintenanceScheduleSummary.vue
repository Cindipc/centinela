<script setup lang="ts">
import type { MaintenanceSchedule } from '@backend/types'

defineProps<{
  schedule: MaintenanceSchedule
  category: string
}>()

const frequencyLabels: Record<MaintenanceSchedule['frequency'], string> = {
  weekly: 'Semanal',
  monthly: 'Mensual',
  quarterly: 'Trimestral',
  semiannual: 'Semestral',
  annual: 'Anual',
}

function formatDate(value: string): string {
  return new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString('es-ES', {
    dateStyle: 'medium',
  })
}
</script>

<template>
  <div class="summary">
    <strong>{{ schedule.equipmentName }}</strong>
    <span>{{ schedule.serialNumber ?? 'Sin serie' }} · {{ schedule.category }} · {{ schedule.zone ?? 'Sin zona' }}</span>
    <span>{{ schedule.departmentName ?? 'Sin departamento' }} · {{ schedule.assignedToName }}</span>
    <span>{{ frequencyLabels[schedule.frequency] }} · {{ category }} · {{ formatDate(schedule.nextDueAt) }}</span>
    <small v-if="schedule.instructions">{{ schedule.instructions }}</small>
  </div>
</template>

<style scoped>
.summary {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  font-size: 12px;
}

.summary strong {
  font-size: 14px;
}

.summary small {
  color: var(--text-muted);
}
</style>
