<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useAuth } from '@/composables/useAuth'
import type { Incident, IncidentStatus, Profile } from '@backend/types'
import { STATUS_LABELS } from '@/composables/useIncidentQueue'

const props = defineProps<{
  incident: Incident
  staff: Profile[]
  busy?: boolean
}>()
const { isLicenseReadOnly } = useAuth()

const emit = defineEmits<{
  save: [patch: { status?: IncidentStatus; resolutionNote?: string | null; assignedTo?: string | null }]
}>()

const resolutionNote = ref(props.incident.resolutionNote ?? '')
const assignedTo = ref(props.incident.assignedTo ?? '')
const error = ref<string | null>(null)

watch(
  () => [props.incident.id, props.incident.status, props.incident.assignedTo, props.incident.resolutionNote],
  () => {
    resolutionNote.value = props.incident.resolutionNote ?? ''
    assignedTo.value = props.incident.assignedTo ?? ''
    error.value = null
  }
)

const resolved = computed(() => props.incident.status === 'resuelto')

const assignableStaff = computed(() => {
  const role = props.incident.type === 'seguridad' ? 'seguridad' : 'ti'
  const options = props.staff.filter((person) => person.role === role)
  const current = props.incident.assignedTo
  if (current && !options.some((person) => person.id === current)) {
    const person = props.staff.find((item) => item.id === current)
    if (person) return [...options, person]
  }
  return options
})

const canSaveAssignment = computed(() => {
  if (resolved.value) return false
  const current = props.incident.assignedTo ?? ''
  if (assignedTo.value === current) return false
  if (!assignedTo.value) return props.incident.status === 'reportado'
  return true
})

const canStartAttention = computed(() => props.incident.status === 'asignado')
const canResolve = computed(() => props.incident.status !== 'reportado' && !resolved.value)

function saveAssignment() {
  if (!canSaveAssignment.value) return
  error.value = null
  const patch: { assignedTo: string | null; status?: IncidentStatus } = {
    assignedTo: assignedTo.value || null,
  }
  if (!assignedTo.value) {
    patch.status = 'reportado'
  } else if (props.incident.status === 'reportado') {
    patch.status = 'asignado'
  }
  emit('save', patch)
}

function startAttention() {
  if (!props.incident.assignedTo) {
    error.value = 'Asigna un responsable antes de iniciar la atención.'
    return
  }
  error.value = null
  emit('save', { status: 'en_atencion' })
}

function resolve() {
  if (!resolutionNote.value.trim()) {
    error.value = 'Escribe una nota de resolución para cerrar el reporte.'
    return
  }
  error.value = null
  emit('save', { status: 'resuelto', resolutionNote: resolutionNote.value.trim() })
}
</script>

<template>
  <section class="card actions">
    <header class="actions__head">
      <h3 class="actions__title">Gestión del reporte</h3>
      <span class="badge" :class="`status--${incident.status}`">
        {{ STATUS_LABELS[incident.status] }}
      </span>
    </header>

    <template v-if="!resolved">
      <p v-if="incident.status === 'reportado'" class="actions__hint text-muted">
        Asigna un responsable para pasar el reporte a <strong>Asignado</strong>.
      </p>
      <p v-else-if="incident.status === 'asignado'" class="actions__hint text-muted">
        {{ incident.assignedToName ?? 'El responsable' }} debe iniciar la atención al comenzar el trabajo.
      </p>
      <p v-else class="actions__hint text-muted">
        El reporte está <strong>En atención</strong>. Registra la nota de resolución al terminar.
      </p>

      <div class="actions__row">
        <label class="field">
          <span>Responsable</span>
          <select v-model="assignedTo" :disabled="isLicenseReadOnly">
            <option value="">Sin asignar</option>
            <option v-for="person in assignableStaff" :key="person.id" :value="person.id">
              {{ person.name }}
            </option>
          </select>
        </label>
        <button
          class="btn btn--ghost actions__assign"
          type="button"
          :disabled="isLicenseReadOnly || busy || !canSaveAssignment"
          @click="saveAssignment"
        >
          Guardar responsable
        </button>
      </div>

      <label class="field">
        <span>Nota de resolución</span>
        <textarea
          v-model="resolutionNote"
          :disabled="isLicenseReadOnly"
          rows="3"
          placeholder="Qué se hizo, con qué resultado, si hace falta una visita posterior..."
        ></textarea>
      </label>

      <div class="actions__foot">
        <button
          v-if="canStartAttention"
          class="btn btn--ghost"
          type="button"
          :disabled="isLicenseReadOnly || busy"
          @click="startAttention"
        >
          Iniciar atención
        </button>
        <button
          v-if="canResolve"
          class="btn"
          type="button"
          :disabled="isLicenseReadOnly || busy || !resolutionNote.trim()"
          @click="resolve"
        >
          Marcar como resuelto
        </button>
      </div>

      <p v-if="error" class="actions__error" role="alert">{{ error }}</p>
    </template>

    <template v-else>
      <p class="actions__closed">
        Este reporte está cerrado.
        <span v-if="incident.resolvedAt" class="text-muted">
          {{ new Date(incident.resolvedAt).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' }) }}
        </span>
      </p>
      <div v-if="incident.resolutionNote" class="actions__resolution">
        <strong>Nota de resolución:</strong> {{ incident.resolutionNote }}
      </div>
    </template>
  </section>
</template>

<style scoped>
.actions {
  padding: 18px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.actions__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.actions__title {
  margin: 0;
  font-size: 15px;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: var(--text-muted);
}

.actions__hint {
  margin: 0;
  font-size: 13px;
}

.actions__row {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 12px;
  align-items: end;
}

.actions__assign {
  white-space: nowrap;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-muted);
}

.field select,
.field textarea {
  background: var(--input-bg);
  border: 1px solid var(--input-border);
  border-radius: 10px;
  color: var(--text);
  padding: 10px 12px;
  outline: none;
  text-transform: none;
  letter-spacing: normal;
  font-size: 14px;
  transition: border-color 0.2s, box-shadow 0.2s;
}

.field select:focus,
.field textarea:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px rgba(47, 224, 234, 0.16), 0 0 18px rgba(47, 224, 234, 0.22);
}

.actions__foot {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  flex-wrap: wrap;
}

.actions__error {
  margin: 0;
  color: var(--danger);
  font-size: 13px;
}

.actions__closed {
  margin: 0;
  font-size: 14px;
}

.actions__resolution {
  padding: 12px 14px;
  border-radius: 10px;
  background: var(--success-soft);
  border: 1px solid rgba(85, 224, 176, 0.35);
  font-size: 14px;
}

@media (max-width: 640px) {
  .actions__row {
    grid-template-columns: 1fr;
  }

  .actions__foot {
    flex-direction: column-reverse;
  }
}
</style>
