<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { STATUS_LABELS, ageLabel } from '@/composables/useIncidentQueue'
import { getIncidentHistory } from '@backend/api/incidentsApi'
import { listEvidence } from '@backend/api/evidenceApi'
import { useAuth } from '@/composables/useAuth'
import type {
  Incident,
  IncidentEvidence,
  IncidentHistoryEntry,
  IncidentStatus,
  Profile,
} from '@backend/types'

const props = defineProps<{
  incident: Incident | null
  /** Lista del personal para asignación (solo admin). */
  staff?: Profile[]
  /** Cambiar estado desde el cajón (admin; TI en incidencias de equipo). */
  allowStatusChange?: boolean
  /** Asignar a otro miembro del personal (admin). */
  allowAssign?: boolean
  /** Autoasignarse la incidencia (TI en incidencias de equipo). */
  allowSelfAssign?: boolean
  /** Enlace a la ficha completa solo si el rol puede abrir esa ruta. */
  detailLink?: 'seguridad' | 'ti' | null
}>()
const { isLicenseReadOnly } = useAuth()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'update-status', payload: { status: IncidentStatus; resolutionNote?: string | null }): void
  (e: 'assign', profileId: string): void
  (e: 'self-assign'): void
}>()

const typeLabels: Record<Incident['type'], string> = {
  seguridad: 'Seguridad',
  equipo: 'Equipo / TI',
}

const selectedStatus = ref<IncidentStatus>('reportado')
const selectedAssignee = ref('')
const resolutionNote = ref('')
const evidence = ref<IncidentEvidence[]>([])
const history = ref<IncidentHistoryEntry[]>([])
const detailsError = ref<string | null>(null)

watch(
  () => props.incident,
  (incident) => {
    selectedStatus.value = incident?.status ?? 'reportado'
    selectedAssignee.value = incident?.assignedTo ?? ''
    resolutionNote.value = incident?.resolutionNote ?? ''
  },
  { immediate: true }
)

async function loadDetails(id: string): Promise<void> {
  const [evidenceResult, historyResult] = await Promise.allSettled([
    listEvidence(id),
    getIncidentHistory(id),
  ])
  if (props.incident?.id !== id) return
  evidence.value = evidenceResult.status === 'fulfilled' ? evidenceResult.value : []
  history.value = historyResult.status === 'fulfilled' ? historyResult.value : []
  detailsError.value =
    evidenceResult.status === 'rejected' || historyResult.status === 'rejected'
      ? 'No se pudo cargar la evidencia o el historial.'
      : null
}

watch(
  () => [props.incident?.id, props.incident?.status, props.incident?.assignedTo] as const,
  ([id]) => {
    if (id) void loadDetails(id)
  },
  { immediate: true }
)

const assignableStaff = computed(() => {
  const incident = props.incident
  if (!incident) return []
  const role = incident.type === 'seguridad' ? 'seguridad' : 'ti'
  const options = (props.staff ?? []).filter((person) => person.role === role)
  const current = incident.assignedTo
  if (current && !options.some((person) => person.id === current)) {
    const person = props.staff?.find((item) => item.id === current)
    if (person) return [...options, person]
  }
  return options
})

const statusOptions = computed<IncidentStatus[]>(() => {
  const incident = props.incident
  if (!incident) return []
  if (incident.status === 'reportado') {
    return ['reportado']
  }
  if (incident.status === 'asignado') {
    return ['asignado', 'en_atencion', 'resuelto']
  }
  if (incident.status === 'en_atencion') {
    return ['en_atencion', 'resuelto']
  }
  return ['resuelto']
})

const canEditStatus = computed(
  () => Boolean(props.allowStatusChange) && props.incident?.status !== 'resuelto'
)

const canAssign = computed(
  () =>
    Boolean(props.allowAssign) &&
    props.incident !== null &&
    props.incident.status !== 'resuelto'
)

const canSelfAssign = computed(
  () =>
    Boolean(props.allowSelfAssign) &&
    props.incident !== null &&
    props.incident.status !== 'resuelto'
)

const needsResolutionNote = computed(() => selectedStatus.value === 'resuelto')
const canSubmitStatus = computed(
  () =>
    selectedStatus.value !== props.incident?.status &&
    (!needsResolutionNote.value || resolutionNote.value.trim().length > 0)
)

function submitStatus() {
  if (!canSubmitStatus.value) return
  emit('update-status', {
    status: selectedStatus.value,
    resolutionNote: needsResolutionNote.value ? resolutionNote.value.trim() : undefined,
  })
}

const fecha = computed(() => (props.incident ? formatDate(props.incident.createdAt) : ''))

function formatDate(value: string): string {
  return new Date(value).toLocaleString('es-ES', {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && props.incident) emit('close')
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))

watch(
  () => props.incident?.id,
  (id) => {
    if (!id) return
    const panel = document.querySelector<HTMLElement>('.drawer')
    panel?.focus()
  }
)
</script>

<template>
  <Teleport to="body">
    <Transition name="drawer">
      <div v-if="incident" class="drawer-backdrop" @click.self="emit('close')">
        <aside
          class="drawer card"
          role="dialog"
          aria-modal="true"
          :aria-label="`Detalle de ${incident.code}`"
          tabindex="-1"
        >
          <header class="drawer__head">
            <div class="drawer__headings">
              <span class="drawer__code">{{ incident.code }}</span>
              <h2>{{ incident.title }}</h2>
            </div>
            <button class="drawer__close" type="button" aria-label="Cerrar detalle" @click="emit('close')">
              ✕
            </button>
          </header>

          <div class="drawer__badges">
            <span class="badge" :class="`priority--${incident.priority}`">{{ incident.priority }}</span>
            <span class="badge" :class="`status--${incident.status}`">
              {{ STATUS_LABELS[incident.status] }}
            </span>
            <span class="badge drawer__type">{{ typeLabels[incident.type] }}</span>
          </div>

          <section class="drawer__evidence" aria-label="Evidencia fotográfica">
            <h3>Evidencia</h3>
            <ul class="drawer__gallery">
              <li v-for="(item, index) in evidence" :key="item.id">
                <a
                  v-if="item.url"
                  :href="item.url"
                  target="_blank"
                  rel="noopener"
                  :aria-label="`Abrir evidencia ${index + 1} de ${incident.code}`"
                >
                  <img class="drawer__photo" :src="item.url" :alt="`Evidencia ${index + 1} de ${incident.code}`" />
                </a>
                <span v-if="item.caption" class="text-muted drawer__caption">{{ item.caption }}</span>
              </li>
              <li v-if="evidence.length === 0 && incident.photoUrl">
                <a
                  :href="incident.photoUrl"
                  target="_blank"
                  rel="noopener"
                  :aria-label="`Abrir foto de ${incident.code}`"
                >
                  <img class="drawer__photo" :src="incident.photoUrl" :alt="`Foto de ${incident.code}`" />
                </a>
              </li>
            </ul>
            <p v-if="evidence.length === 0 && !incident.photoUrl" class="text-muted drawer__hint">
              Sin fotos adjuntas.
            </p>
            <p v-if="detailsError" class="drawer__hint" role="status">{{ detailsError }}</p>
          </section>

          <p v-if="incident.description" class="drawer__desc">{{ incident.description }}</p>
          <p v-else class="text-muted drawer__desc">Sin descripción.</p>

          <dl class="drawer__meta">
            <div>
              <dt>Zona</dt>
              <dd>{{ incident.zone ?? 'Sin zona asignada' }}</dd>
            </div>
            <div>
              <dt>Reportó</dt>
              <dd>{{ incident.reportedByName ?? 'Anónimo' }}</dd>
            </div>
            <div>
              <dt>Asignada a</dt>
              <dd>{{ incident.assignedToName ?? 'Sin asignar' }}</dd>
            </div>
            <div>
              <dt>Registrada</dt>
              <dd>{{ fecha }} · {{ ageLabel(incident.createdAt) }}</dd>
            </div>
            <div v-if="incident.location">
              <dt>Coordenadas</dt>
              <dd>{{ incident.location.lat.toFixed(5) }}, {{ incident.location.lng.toFixed(5) }}</dd>
            </div>
          </dl>

          <section
            v-if="canEditStatus || canAssign || canSelfAssign"
            class="drawer__actions"
            aria-label="Acciones sobre la incidencia"
          >
            <div v-if="canEditStatus" class="drawer__field">
              <label :for="`drawer-status-${incident.id}`">Estado</label>
              <select
                :id="`drawer-status-${incident.id}`"
                v-model="selectedStatus"
                :disabled="statusOptions.length < 2"
              >
                <option v-for="option in statusOptions" :key="option" :value="option">
                  {{ STATUS_LABELS[option] }}
                </option>
              </select>

              <template v-if="needsResolutionNote">
                <label :for="`drawer-note-${incident.id}`">Nota de resolución</label>
                <textarea
                  :id="`drawer-note-${incident.id}`"
                  v-model="resolutionNote"
                  :disabled="isLicenseReadOnly"
                  class="drawer__textarea"
                  rows="3"
                  placeholder="Describe qué se hizo y con qué resultado."
                ></textarea>
                <p v-if="!resolutionNote.trim()" class="drawer__hint">
                  La nota es obligatoria para cerrar el reporte.
                </p>
              </template>

              <button
                v-if="selectedStatus !== incident.status"
                class="btn"
                type="button"
                :disabled="isLicenseReadOnly || !canSubmitStatus"
                @click="submitStatus"
              >
                Guardar estado
              </button>
            </div>

            <div v-if="canAssign" class="drawer__field">
              <label :for="`drawer-assign-${incident.id}`">Responsable</label>
              <select
                :id="`drawer-assign-${incident.id}`"
                v-model="selectedAssignee"
                :disabled="isLicenseReadOnly"
                @change="emit('assign', selectedAssignee)"
              >
                <option value="" :disabled="incident.status === 'en_atencion'">Sin asignar</option>
                <option v-for="person in assignableStaff" :key="person.id" :value="person.id">
                  {{ person.name }}
                </option>
              </select>
            </div>

            <button
              v-if="canSelfAssign"
              class="btn btn--ghost"
              type="button"
              :disabled="isLicenseReadOnly"
              @click="emit('self-assign')"
            >
              Asignarme
            </button>
          </section>

          <section class="drawer__history" aria-label="Historial de estados">
            <h3>Historial</h3>
            <p v-if="history.length === 0" class="text-muted drawer__hint">Sin cambios registrados.</p>
            <ol v-else class="drawer__timeline">
              <li v-for="entry in history" :key="entry.id">
                <strong>{{ STATUS_LABELS[entry.toStatus] ?? entry.toStatus }}</strong>
                <span class="text-muted">
                  {{ formatDate(entry.createdAt) }} · {{ entry.changedByName ?? 'Sistema' }}
                  <template v-if="entry.assignedToName">· {{ entry.assignedToName }}</template>
                </span>
                <p v-if="entry.note">{{ entry.note }}</p>
              </li>
            </ol>
          </section>

          <div v-if="incident.resolutionNote" class="drawer__resolution">
            <strong>Nota de resolución:</strong> {{ incident.resolutionNote }}
          </div>

          <footer class="drawer__footer">
            <router-link
              v-if="detailLink === 'seguridad'"
              class="btn btn--ghost"
              :to="{ name: 'seguridad-detalle', params: { id: incident.id } }"
            >
              Abrir ficha
            </router-link>
            <router-link
              v-else-if="detailLink === 'ti'"
              class="btn btn--ghost"
              :to="{ name: 'ti-ticket', params: { id: incident.id } }"
            >
              Abrir ticket
            </router-link>
            <button class="btn" type="button" @click="emit('close')">Cerrar</button>
          </footer>
        </aside>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.drawer-backdrop {
  position: fixed;
  inset: 0;
  z-index: 90;
  background: var(--overlay);
  backdrop-filter: blur(4px);
  display: flex;
  justify-content: flex-end;
}

.drawer {
  width: min(420px, 100%);
  height: 100%;
  overflow-y: auto;
  padding: 20px;
  border-radius: 0;
  display: flex;
  flex-direction: column;
  gap: 14px;
  outline: none;
}

.drawer__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.drawer__headings {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.drawer__code {
  font-size: 12px;
  letter-spacing: 0.12em;
  color: var(--accent);
  font-weight: 700;
}

.drawer__head h2 {
  margin: 0;
  font-size: 18px;
  line-height: 1.3;
}

.drawer__close {
  border: 1px solid var(--input-border);
  background: transparent;
  color: var(--text-muted);
  border-radius: 8px;
  width: 32px;
  height: 32px;
  flex-shrink: 0;
}

.drawer__close:hover {
  color: var(--accent);
  border-color: var(--accent);
}

.drawer__badges {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.drawer__type {
  background: var(--accent-soft);
  color: var(--accent);
}

.drawer__photo {
  width: 100%;
  max-height: 240px;
  object-fit: cover;
  border-radius: 10px;
  border: 1px solid var(--border);
}

.drawer__evidence h3,
.drawer__history h3 {
  margin: 0 0 8px;
  font-size: 12px;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--text-muted);
}

.drawer__gallery {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.drawer__gallery li {
  flex: 1 1 120px;
  min-width: 0;
}

.drawer__gallery .drawer__photo {
  max-height: 140px;
}

.drawer__caption {
  display: block;
  margin-top: 4px;
  font-size: 11px;
}

.drawer__timeline {
  list-style: none;
  margin: 0;
  padding: 0 0 0 12px;
  border-left: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.drawer__timeline li {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 12px;
}

.drawer__timeline span {
  font-size: 11px;
}

.drawer__timeline p {
  margin: 2px 0 0;
  font-size: 12px;
  line-height: 1.45;
}

.drawer__desc {
  margin: 0;
  font-size: 14px;
  line-height: 1.55;
  white-space: pre-wrap;
}

.drawer__meta {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.drawer__meta div {
  display: flex;
  justify-content: space-between;
  gap: 14px;
  font-size: 13px;
}

.drawer__meta dt {
  color: var(--text-muted);
  text-transform: uppercase;
  letter-spacing: 0.06em;
  font-size: 11px;
  padding-top: 2px;
}

.drawer__meta dd {
  margin: 0;
  text-align: right;
  font-weight: 600;
}

.drawer__actions {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  border: 1px dashed var(--input-border);
  border-radius: 10px;
}

.drawer__field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.drawer__field label {
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--text-muted);
}

.drawer__field select,
.drawer__textarea {
  background: var(--input-solid, var(--bg-card));
  color: var(--text);
  border: 1px solid var(--input-border);
  border-radius: 8px;
  padding: 8px 10px;
  font-size: 13px;
  font-family: inherit;
  resize: vertical;
}

.drawer__hint {
  margin: 0;
  font-size: 11px;
  color: var(--text-muted);
}

.drawer__resolution {
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--bg-card);
  font-size: 13px;
  line-height: 1.45;
}

.drawer__footer {
  margin-top: auto;
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  padding-top: 8px;
}

.drawer__footer .btn {
  text-decoration: none;
}

.drawer-enter-active,
.drawer-leave-active {
  transition: opacity 0.2s ease;
}

.drawer-enter-from,
.drawer-leave-to {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .drawer-enter-active,
  .drawer-leave-active {
    transition: none;
  }
}
</style>
