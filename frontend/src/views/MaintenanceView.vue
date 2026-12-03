<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import {
  completeMaintenance,
  createMaintenanceSchedule,
  getMaintenanceDashboard,
  updateMaintenanceSchedule,
  type MaintenanceDashboardData,
} from '@backend/api/maintenanceApi'
import MaintenanceScheduleSummary from '@/components/maintenance/MaintenanceScheduleSummary.vue'
import { useAuth } from '@/composables/useAuth'
import { useIncidentsStore } from '@/stores/incidents'
import type {
  Equipment,
  EquipmentStatus,
  MaintenanceFrequency,
  MaintenanceSchedule,
} from '@backend/types'

const { context, isLicenseReadOnly } = useAuth()
const incidents = useIncidentsStore()
const data = ref<MaintenanceDashboardData | null>(null)
const loading = ref(true)
const saving = ref(false)
const error = ref<string | null>(null)
const notice = ref<string | null>(null)
const formOpen = ref(false)
const editing = ref<MaintenanceSchedule | null>(null)
const recording = ref<MaintenanceSchedule | null>(null)

const filters = reactive({ departmentId: '', equipmentId: '', assignedTo: '' })
const today = new Date().toISOString().slice(0, 10)

const scheduleForm = reactive({
  equipmentId: '',
  departmentId: '',
  assignedTo: '',
  frequency: 'monthly' as MaintenanceFrequency,
  startDate: today,
  nextDueAt: today,
  instructions: '',
})

const recordForm = reactive({
  equipmentStatus: 'operativo' as EquipmentStatus,
  activities: '',
  observations: '',
  recommendations: '',
  nextDueAt: '',
  createIncident: false,
})

const frequencyLabels: Record<MaintenanceFrequency, string> = {
  weekly: 'Semanal',
  monthly: 'Mensual',
  quarterly: 'Trimestral',
  semiannual: 'Semestral',
  annual: 'Anual',
}
const statusLabels: Record<EquipmentStatus, string> = {
  operativo: 'Operativo',
  en_reparacion: 'En reparación',
  caido: 'Caído',
  con_falla: 'Con falla',
}

const technicians = computed(() => data.value?.staff.filter((person) => person.role === 'ti') ?? [])
const selectedEquipment = computed<Equipment | null>(
  () => data.value?.equipment.find((item) => item.id === scheduleForm.equipmentId) ?? null
)
const selectedEquipmentDepartmentId = computed(() => {
  const equipment = selectedEquipment.value
  if (!equipment || !data.value) return ''
  return data.value.zones.find((zone) => zone.id === equipment.zoneId)?.departmentId ?? ''
})
const selectedEquipmentDepartmentName = computed(() => {
  const departmentId = selectedEquipmentDepartmentId.value
  return departmentId
    ? data.value?.departments.find((item) => item.id === departmentId)?.name ?? 'Sin departamento'
    : 'Sin departamento'
})

watch(
  () => scheduleForm.equipmentId,
  () => {
    if (!editing.value) scheduleForm.departmentId = selectedEquipmentDepartmentId.value
  }
)

const filteredSchedules = computed(() =>
  (data.value?.schedules ?? []).filter((schedule) =>
    (!filters.departmentId || schedule.departmentId === filters.departmentId) &&
    (!filters.equipmentId || schedule.equipmentId === filters.equipmentId) &&
    (!filters.assignedTo || schedule.assignedTo === filters.assignedTo)
  )
)

const filteredRecords = computed(() =>
  (data.value?.records ?? []).filter((record) => {
    const schedule = data.value?.schedules.find((item) => item.id === record.scheduleId)
    const equipment = data.value?.equipment.find((item) => item.id === record.equipmentId)
    const departmentId =
      schedule?.departmentId ??
      data.value?.zones.find((zone) => zone.id === equipment?.zoneId)?.departmentId ??
      null
    return (
      (!filters.departmentId || departmentId === filters.departmentId) &&
      (!filters.equipmentId || record.equipmentId === filters.equipmentId) &&
      (!filters.assignedTo || schedule?.assignedTo === filters.assignedTo)
    )
  })
)

function dueCategory(schedule: MaintenanceSchedule): 'Vencido' | 'Hoy' | 'Próximo' | 'Pausado' {
  if (!schedule.isActive) return 'Pausado'
  if (schedule.nextDueAt < today) return 'Vencido'
  if (schedule.nextDueAt === today) return 'Hoy'
  return 'Próximo'
}

const activeSchedules = computed(() => filteredSchedules.value.filter((schedule) => schedule.isActive))
const overdue = computed(() => activeSchedules.value.filter((schedule) => schedule.nextDueAt < today))
const dueToday = computed(() => activeSchedules.value.filter((schedule) => schedule.nextDueAt === today))
const upcoming = computed(() => activeSchedules.value.filter((schedule) => schedule.nextDueAt > today))
const paused = computed(() => filteredSchedules.value.filter((schedule) => !schedule.isActive))

async function load() {
  const organizationId = context.value?.organizationId
  if (!organizationId) {
    error.value = 'No se encontró la universidad activa de esta sesión.'
    loading.value = false
    return
  }
  error.value = null
  loading.value = true
  try {
    data.value = await getMaintenanceDashboard(organizationId)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'No se pudo cargar el mantenimiento.'
  } finally {
    loading.value = false
  }
}

onMounted(load)

function resetScheduleForm() {
  scheduleForm.equipmentId = ''
  scheduleForm.departmentId = ''
  scheduleForm.assignedTo = ''
  scheduleForm.frequency = 'monthly'
  scheduleForm.startDate = today
  scheduleForm.nextDueAt = today
  scheduleForm.instructions = ''
}

function openCreate() {
  editing.value = null
  resetScheduleForm()
  formOpen.value = true
}

function openEdit(schedule: MaintenanceSchedule) {
  editing.value = schedule
  scheduleForm.equipmentId = schedule.equipmentId
  scheduleForm.departmentId = schedule.departmentId ?? ''
  scheduleForm.assignedTo = schedule.assignedTo
  scheduleForm.frequency = schedule.frequency
  scheduleForm.startDate = schedule.startDate
  scheduleForm.nextDueAt = schedule.nextDueAt
  scheduleForm.instructions = schedule.instructions ?? ''
  formOpen.value = true
}

async function saveSchedule() {
  error.value = null
  notice.value = null
  if (isLicenseReadOnly.value) {
    error.value = 'La licencia no está activa; no se puede modificar el mantenimiento.'
    return
  }
  if (scheduleForm.nextDueAt < scheduleForm.startDate) {
    error.value = 'La siguiente revisión no puede ser anterior a la fecha de inicio.'
    return
  }
  const organizationId = context.value?.organizationId
  if (!organizationId) {
    error.value = 'No se encontró la universidad activa.'
    return
  }
  saving.value = true
  try {
    const input = {
      organizationId,
      equipmentId: scheduleForm.equipmentId,
      departmentId: scheduleForm.departmentId || null,
      assignedTo: scheduleForm.assignedTo,
      frequency: scheduleForm.frequency,
      startDate: scheduleForm.startDate,
      nextDueAt: scheduleForm.nextDueAt,
      instructions: scheduleForm.instructions.trim() || null,
    }
    if (editing.value) {
      await updateMaintenanceSchedule(editing.value.id, input)
      notice.value = 'Programa de mantenimiento actualizado.'
    } else {
      await createMaintenanceSchedule(input)
      notice.value = 'Programa de mantenimiento creado.'
    }
    formOpen.value = false
    await load()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'No se pudo guardar el programa.'
  } finally {
    saving.value = false
  }
}

async function toggleSchedule(schedule: MaintenanceSchedule) {
  if (isLicenseReadOnly.value) return
  error.value = null
  notice.value = null
  saving.value = true
  try {
    await updateMaintenanceSchedule(schedule.id, { isActive: !schedule.isActive })
    notice.value = schedule.isActive ? 'Programa pausado.' : 'Programa reactivado.'
    await load()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'No se pudo cambiar el programa.'
  } finally {
    saving.value = false
  }
}

function openRecord(schedule: MaintenanceSchedule) {
  recording.value = schedule
  recordForm.equipmentStatus = schedule.equipmentStatus
  recordForm.activities = ''
  recordForm.observations = ''
  recordForm.recommendations = ''
  recordForm.nextDueAt = ''
  recordForm.createIncident = false
}

async function saveRecord() {
  const schedule = recording.value
  if (!schedule) return
  error.value = null
  notice.value = null
  if (isLicenseReadOnly.value) {
    error.value = 'La licencia no está activa; no se puede registrar una revisión.'
    return
  }
  if (!recordForm.activities.trim()) {
    error.value = 'Describe las actividades realizadas.'
    return
  }
  saving.value = true
  try {
    const result = await completeMaintenance({
      scheduleId: schedule.id,
      equipmentStatus: recordForm.equipmentStatus,
      activities: recordForm.activities.trim(),
      observations: recordForm.observations.trim() || null,
      recommendations: recordForm.recommendations.trim() || null,
      nextDueAt: recordForm.nextDueAt || null,
    })
    recording.value = null
    notice.value = `Revisión registrada. Siguiente fecha: ${result.nextDueAt}.`
    await load()

    if (recordForm.createIncident && recordForm.equipmentStatus !== 'operativo') {
      try {
        await incidents.addIncident({
          type: 'equipo',
          category: schedule.category,
          title: `Falla detectada en ${schedule.equipmentName}`,
          description: [
            recordForm.observations.trim(),
            recordForm.recommendations.trim() ? `Recomendación: ${recordForm.recommendations.trim()}` : '',
          ].filter(Boolean).join('\n') || recordForm.activities.trim(),
          equipmentId: schedule.equipmentId,
          zone: schedule.zone ?? undefined,
          priority: 'medium',
        })
        notice.value += ' Se creó una incidencia de equipo vinculada.'
      } catch (cause) {
        error.value = `La revisión se guardó, pero no se pudo crear la incidencia: ${
          cause instanceof Error ? cause.message : 'error desconocido.'
        }`
      }
    }
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'No se pudo guardar la revisión.'
  } finally {
    saving.value = false
  }
}

function formatDate(value: string): string {
  return new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString('es-ES', {
    dateStyle: 'medium',
  })
}
</script>

<template>
  <div class="maintenance">
    <header class="page-header">
      <div>
        <h1>Mantenimiento preventivo</h1>
        <p class="text-muted">Programas, revisiones y estado del inventario de tu universidad.</p>
      </div>
      <button class="btn" :disabled="isLicenseReadOnly" @click="openCreate">Programar revisión</button>
    </header>

    <p v-if="isLicenseReadOnly" class="maintenance__notice" role="status">
      Licencia en modo de solo lectura: puedes consultar los programas y su historial.
    </p>
    <p v-if="error" class="maintenance__error" role="alert">{{ error }}</p>
    <p v-if="notice" class="maintenance__notice" role="status">{{ notice }}</p>
    <p v-if="loading" class="text-muted">Cargando calendario de mantenimiento...</p>

    <template v-if="data">
      <form class="card maintenance__filters" @submit.prevent>
        <label class="field">
          <span>Departamento</span>
          <select v-model="filters.departmentId">
            <option value="">Todos</option>
            <option v-for="department in data.departments" :key="department.id" :value="department.id">{{ department.name }}</option>
          </select>
        </label>
        <label class="field">
          <span>Equipo</span>
          <select v-model="filters.equipmentId">
            <option value="">Todos</option>
            <option v-for="item in data.equipment" :key="item.id" :value="item.id">{{ item.name }} · {{ item.serialNumber ?? 'sin serie' }}</option>
          </select>
        </label>
        <label class="field">
          <span>Técnico responsable</span>
          <select v-model="filters.assignedTo">
            <option value="">Todos</option>
            <option v-for="person in technicians" :key="person.id" :value="person.id">{{ person.name }}</option>
          </select>
        </label>
      </form>

      <section class="maintenance__summary">
        <article class="card"><strong>{{ dueToday.length }}</strong><span>Para hoy</span></article>
        <article class="card"><strong>{{ overdue.length }}</strong><span>Vencidas</span></article>
        <article class="card"><strong>{{ upcoming.length }}</strong><span>Próximas</span></article>
        <article class="card"><strong>{{ filteredRecords.length }}</strong><span>Revisiones completadas</span></article>
      </section>

      <section class="maintenance__agenda">
        <article class="card maintenance__section">
          <h2>Vencidas</h2>
          <p v-if="!overdue.length" class="text-muted">No hay revisiones vencidas.</p>
          <div v-for="schedule in overdue" :key="schedule.id" class="maintenance__item">
            <MaintenanceScheduleSummary :schedule="schedule" :category="dueCategory(schedule)" />
            <div class="maintenance__actions">
              <button class="btn btn--ghost btn--small" :disabled="isLicenseReadOnly" @click="openRecord(schedule)">Registrar revisión</button>
              <button class="btn btn--ghost btn--small" :disabled="isLicenseReadOnly" @click="openEdit(schedule)">Editar</button>
            </div>
          </div>
        </article>
        <article class="card maintenance__section">
          <h2>Programadas para hoy</h2>
          <p v-if="!dueToday.length" class="text-muted">No hay revisiones para hoy.</p>
          <div v-for="schedule in dueToday" :key="schedule.id" class="maintenance__item">
            <MaintenanceScheduleSummary :schedule="schedule" :category="dueCategory(schedule)" />
            <div class="maintenance__actions">
              <button class="btn btn--ghost btn--small" :disabled="isLicenseReadOnly" @click="openRecord(schedule)">Registrar revisión</button>
              <button class="btn btn--ghost btn--small" :disabled="isLicenseReadOnly" @click="openEdit(schedule)">Editar</button>
            </div>
          </div>
        </article>
        <article class="card maintenance__section">
          <h2>Próximas</h2>
          <p v-if="!upcoming.length" class="text-muted">No hay revisiones próximas.</p>
          <div v-for="schedule in upcoming" :key="schedule.id" class="maintenance__item">
            <MaintenanceScheduleSummary :schedule="schedule" :category="dueCategory(schedule)" />
            <div class="maintenance__actions">
              <button class="btn btn--ghost btn--small" :disabled="isLicenseReadOnly" @click="openRecord(schedule)">Registrar revisión</button>
              <button class="btn btn--ghost btn--small" :disabled="isLicenseReadOnly" @click="openEdit(schedule)">Editar</button>
            </div>
          </div>
        </article>
        <article v-if="paused.length" class="card maintenance__section">
          <h2>Programas pausados</h2>
          <div v-for="schedule in paused" :key="schedule.id" class="maintenance__item">
            <MaintenanceScheduleSummary :schedule="schedule" :category="dueCategory(schedule)" />
            <button class="btn btn--ghost btn--small" :disabled="isLicenseReadOnly" @click="toggleSchedule(schedule)">Reactivar</button>
          </div>
        </article>
      </section>

      <section class="card maintenance__records">
        <h2>Historial de revisiones</h2>
        <p v-if="!filteredRecords.length" class="text-muted">Todavía no hay revisiones completadas para estos filtros.</p>
        <article v-for="record in filteredRecords" :key="record.id" class="maintenance__record">
          <div>
            <strong>{{ record.equipmentName }}</strong>
            <span class="text-muted"> · {{ formatDate(record.performedAt) }} · {{ record.performedByName }}</span>
          </div>
          <span class="badge" :class="`status--${record.equipmentStatus}`">{{ statusLabels[record.equipmentStatus] }}</span>
          <p>{{ record.activities }}</p>
          <p v-if="record.observations" class="text-muted">{{ record.observations }}</p>
          <p v-if="record.recommendations"><strong>Recomendaciones:</strong> {{ record.recommendations }}</p>
          <small v-if="record.nextDueAt" class="text-muted">Siguiente revisión: {{ formatDate(record.nextDueAt) }}</small>
        </article>
      </section>
    </template>

    <Teleport to="body">
      <div v-if="formOpen" class="maintenance__backdrop" @click.self="formOpen = false">
        <form class="card maintenance__modal" @submit.prevent="saveSchedule">
          <h2>{{ editing ? 'Editar programa' : 'Programar mantenimiento' }}</h2>
          <label class="field">
            <span>Equipo</span>
            <select v-model="scheduleForm.equipmentId" required :disabled="!!editing">
              <option disabled value="">Seleccionar equipo</option>
              <option v-for="item in data?.equipment" :key="item.id" :value="item.id">{{ item.name }} · {{ item.serialNumber ?? 'sin serie' }}</option>
            </select>
          </label>
          <div v-if="selectedEquipment" class="maintenance__equipment">
            <span>{{ selectedEquipment.category }}</span>
            <span>Serie: {{ selectedEquipment.serialNumber ?? '—' }}</span>
            <span>Departamento: {{ selectedEquipmentDepartmentName }}</span>
            <span>Ubicación: {{ selectedEquipment.zone ?? 'Sin zona' }}</span>
          </div>
          <label class="field">
            <span>Departamento</span>
            <select v-model="scheduleForm.departmentId">
              <option value="">Sin departamento</option>
              <option v-for="department in data?.departments" :key="department.id" :value="department.id">{{ department.name }}</option>
            </select>
          </label>
          <label class="field">
            <span>Técnico responsable</span>
            <select v-model="scheduleForm.assignedTo" required>
              <option disabled value="">Seleccionar técnico TI</option>
              <option v-for="person in technicians" :key="person.id" :value="person.id">{{ person.name }}</option>
            </select>
          </label>
          <label class="field">
            <span>Frecuencia</span>
            <select v-model="scheduleForm.frequency">
              <option v-for="(label, value) in frequencyLabels" :key="value" :value="value">{{ label }}</option>
            </select>
          </label>
          <div class="maintenance__form-grid">
            <label class="field"><span>Inicio</span><input v-model="scheduleForm.startDate" type="date" required /></label>
            <label class="field"><span>Siguiente revisión</span><input v-model="scheduleForm.nextDueAt" type="date" required /></label>
          </div>
          <label class="field">
            <span>Instrucciones</span>
            <textarea v-model.trim="scheduleForm.instructions" rows="3" maxlength="2000"></textarea>
          </label>
          <footer class="maintenance__modal-actions">
            <button class="btn btn--ghost" type="button" :disabled="saving" @click="formOpen = false">Cancelar</button>
            <button class="btn" type="submit" :disabled="saving || isLicenseReadOnly">{{ saving ? 'Guardando...' : 'Guardar programa' }}</button>
          </footer>
        </form>
      </div>
      <div v-if="recording" class="maintenance__backdrop" @click.self="recording = null">
        <form class="card maintenance__modal" @submit.prevent="saveRecord">
          <h2>Registrar revisión</h2>
          <p class="text-muted">{{ recording.equipmentName }} · {{ recording.serialNumber ?? 'Sin serie' }}</p>
          <label class="field"><span>Estado del equipo</span>
            <select v-model="recordForm.equipmentStatus">
              <option value="operativo">Operativo</option><option value="en_reparacion">En reparación</option>
              <option value="caido">Caído</option><option value="con_falla">Con falla</option>
            </select>
          </label>
          <label class="field"><span>Actividades realizadas</span><textarea v-model.trim="recordForm.activities" rows="3" required maxlength="4000"></textarea></label>
          <label class="field"><span>Hallazgos y observaciones</span><textarea v-model.trim="recordForm.observations" rows="2" maxlength="3000"></textarea></label>
          <label class="field"><span>Recomendaciones</span><textarea v-model.trim="recordForm.recommendations" rows="2" maxlength="3000"></textarea></label>
          <label class="field"><span>Siguiente fecha (opcional)</span><input v-model="recordForm.nextDueAt" type="date" /></label>
          <label v-if="recordForm.equipmentStatus !== 'operativo'" class="maintenance__check">
            <input v-model="recordForm.createIncident" type="checkbox" />
            Crear una incidencia de equipo vinculada
          </label>
          <footer class="maintenance__modal-actions">
            <button class="btn btn--ghost" type="button" :disabled="saving" @click="recording = null">Cancelar</button>
            <button class="btn" type="submit" :disabled="saving || isLicenseReadOnly">{{ saving ? 'Guardando...' : 'Guardar revisión' }}</button>
          </footer>
        </form>
      </div>
    </Teleport>
  </div>
</template>

<style>
.maintenance { display: flex; flex-direction: column; gap: 16px; }
.maintenance__filters { padding: 14px; display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 12px; }
.maintenance .field { display: flex; flex-direction: column; gap: 6px; color: var(--text-muted); font-size: 12px; }
.maintenance .field input, .maintenance .field select, .maintenance .field textarea { min-width: 0; padding: 9px 10px; border-radius: 8px; border: 1px solid var(--input-border); color: var(--text); background: var(--input-bg); font: inherit; }
.maintenance__summary { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
.maintenance__summary article { padding: 14px; display: flex; flex-direction: column; gap: 4px; color: var(--text-muted); font-size: 12px; }
.maintenance__summary strong { font-size: 22px; color: var(--text); }
.maintenance__agenda { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.maintenance__section, .maintenance__records { padding: 16px; }
.maintenance__section h2, .maintenance__records h2 { margin: 0 0 12px; font-size: 15px; }
.maintenance__item { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 12px 0; border-top: 1px solid var(--border); }
.maintenance__actions { display: flex; gap: 6px; flex-wrap: wrap; }
.maintenance__record { padding: 12px 0; border-top: 1px solid var(--border); font-size: 13px; }
.maintenance__record p { margin: 7px 0 0; }
.maintenance__record .badge { float: right; }
.maintenance__notice, .maintenance__error { margin: 0; padding: 10px 12px; border-radius: 8px; font-size: 13px; }
.maintenance__notice { background: var(--warning-soft); }
.maintenance__error { color: var(--danger); background: var(--danger-soft); }
.maintenance__backdrop { position: fixed; inset: 0; z-index: 120; background: var(--overlay); display: grid; place-items: center; padding: 16px; overflow: auto; }
.maintenance__modal { width: min(100%, 560px); max-height: calc(100vh - 32px); overflow: auto; padding: 20px; display: flex; flex-direction: column; gap: 13px; }
.maintenance__modal h2 { margin: 0; font-size: 18px; }
.maintenance__equipment { display: flex; flex-wrap: wrap; gap: 6px 12px; color: var(--text-muted); font-size: 12px; }
.maintenance__form-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.maintenance__modal-actions { display: flex; justify-content: flex-end; gap: 8px; }
.maintenance__check { display: flex; align-items: center; gap: 8px; font-size: 13px; }
@media (max-width: 720px) { .maintenance__summary { grid-template-columns: repeat(2, 1fr); } .maintenance__agenda { grid-template-columns: 1fr; } .maintenance__item { align-items: flex-start; flex-direction: column; } .maintenance__actions { width: 100%; } .maintenance__form-grid { grid-template-columns: 1fr; } }
</style>
