<script setup lang="ts">
import { computed, reactive, watch } from 'vue'
import { useIncidentAi } from '@/composables/useIncidentAi'
import { useAuth } from '@/composables/useAuth'
import type { Incident, IncidentInput, IncidentPriority, IncidentType, Zone, Profile } from '@backend/types'

const props = defineProps<{
  show: boolean
  incident?: Incident | null
  busy?: boolean
  zones?: Zone[]
  staff?: Profile[]
}>()

const emit = defineEmits<{
  save: [data: IncidentInput, id?: string]
  close: []
}>()

const emptyForm = (): IncidentInput => ({
  title: '',
  description: '',
  type: 'seguridad',
  category: '',
  priority: 'medium',
  zone: '',
  assignedTo: '',
})

const form = reactive<IncidentInput & { id?: string }>(emptyForm())
const { isLicenseReadOnly } = useAuth()
const {
  configured: aiConfigured,
  analyzing: aiAnalyzing,
  error: aiError,
  suggestion: aiSuggestion,
  duplicates: aiDuplicates,
  analyze: analyzeWithAi,
  reset: resetAi,
} = useIncidentAi()

const selectedZoneId = computed(
  () => props.zones?.find((zone) => zone.name === form.zone)?.id ?? null
)

const assignableStaff = computed(() => {
  const role = form.type === 'seguridad' ? 'seguridad' : 'ti'
  const options = (props.staff ?? []).filter((person) => person.role === role)
  const current = props.incident?.assignedTo
  if (current && !options.some((person) => person.id === current)) {
    const person = props.staff?.find((item) => item.id === current)
    if (person) return [...options, person]
  }
  return options
})

watch(
  () => props.show,
  (isOpen) => {
    if (!isOpen) return
    resetAi()
    const base = props.incident
    form.title = base?.title ?? ''
    form.description = base?.description ?? ''
    form.type = (base?.type as IncidentType) ?? 'seguridad'
    form.category = base?.category ?? ''
    form.priority = (base?.priority as IncidentPriority) ?? 'medium'
    form.zone = base?.zone ?? ''
    form.assignedTo = base?.assignedTo ?? ''
    form.id = base?.id
  }
)

function runAi() {
  resetAi()
  void analyzeWithAi({
    type: form.type,
    title: form.title,
    description: form.description,
    zone: form.zone,
    zoneId: selectedZoneId.value,
    excludeIncidentId: form.id ?? null,
  })
}

function applySuggestion() {
  if (!aiSuggestion.value) return
  form.category = aiSuggestion.value.category
  form.priority = aiSuggestion.value.priority
}

function submit() {
  if (!form.title.trim() || !form.description?.trim()) return
  const { id, ...data } = form
  emit('save', { ...data }, id)
}
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div v-if="show" class="modal-backdrop" @click.self="emit('close')">
        <form class="card modal" @submit.prevent="submit" novalidate>
          <header class="modal__head">
            <h2>{{ incident ? 'Editar incidencia' : 'Nueva incidencia' }}</h2>
            <button type="button" class="modal__close" @click="emit('close')">✕</button>
          </header>

          <fieldset class="modal__fields" :disabled="isLicenseReadOnly">
          <div class="modal__body">
            <label class="field">
              <span>Título</span>
              <input v-model.trim="form.title" required placeholder="Resumen del incidente" />
            </label>

            <label class="field">
              <span>Descripción</span>
              <textarea
                v-model.trim="form.description"
                rows="3"
                required
                placeholder="Detalles, personas involucradas, acciones tomadas..."
              ></textarea>
            </label>

            <div class="modal__grid">
              <label class="field">
                <span>Tipo</span>
                <select v-model="form.type" required>
                  <option value="seguridad">Seguridad</option>
                  <option value="equipo">Equipo</option>
                </select>
              </label>

              <label class="field">
                <span>Categoría</span>
                <input v-model.trim="form.category" placeholder="Ej. persona sospechosa" />
              </label>

              <label class="field">
                <span>Prioridad</span>
                <select v-model="form.priority" required>
                  <option value="low">Baja</option>
                  <option value="medium">Media</option>
                  <option value="high">Alta</option>
                  <option value="critical">Crítica</option>
                </select>
              </label>

              <label class="field">
                <span>Zona</span>
                <select v-model="form.zone">
                  <option value="">Seleccionar zona</option>
                  <option v-for="zone in zones" :key="zone.id" :value="zone.name">{{ zone.name }}</option>
                </select>
              </label>

              <label class="field">
                <span>Asignar a (opcional)</span>
                <select v-model="form.assignedTo">
                  <option value="">Sin asignar</option>
                  <option v-for="person in assignableStaff" :key="person.id" :value="person.id">
                    {{ person.name }}
                  </option>
                </select>
              </label>
            </div>

            <section v-if="aiConfigured" class="ai-panel">
              <div class="ai-panel__head">
                <div>
                  <strong>Asistente de IA</strong>
                  <p class="text-muted">Sugerencias de clasificación y posibles duplicados.</p>
                </div>
                <button
                  type="button"
                  class="btn btn--ghost btn--small"
                  :disabled="aiAnalyzing"
                  @click="runAi"
                >
                  {{ aiAnalyzing ? 'Analizando...' : 'Analizar' }}
                </button>
              </div>
              <p v-if="aiError" class="ai-panel__error">{{ aiError }}</p>

              <div v-if="aiSuggestion" class="ai-panel__result">
                <p>
                  <strong>{{ aiSuggestion.category }}</strong> · prioridad
                  {{ aiSuggestion.priority }} · {{ Math.round(aiSuggestion.confidence * 100) }}%
                  confianza
                </p>
                <p class="text-muted">{{ aiSuggestion.summary }}</p>
                <button type="button" class="btn btn--ghost btn--small" @click="applySuggestion">
                  Usar categoría y prioridad sugeridas
                </button>
              </div>

              <div v-if="aiDuplicates?.likelyDuplicate" class="ai-panel__duplicates">
                <strong>Posibles duplicados</strong>
                <ul>
                  <li v-for="candidate in aiDuplicates.candidates" :key="candidate.incidentId">
                    {{ candidate.code }} · {{ candidate.title }} ({{
                      Math.round(candidate.similarity * 100)
                    }}%)
                  </li>
                </ul>
              </div>
            </section>
          </div>
          </fieldset>

          <footer class="modal__foot">
            <button type="button" class="btn btn--ghost" @click="emit('close')">Cancelar</button>
            <button type="submit" class="btn" :disabled="isLicenseReadOnly || busy">
              {{ busy ? 'Guardando...' : 'Guardar' }}
            </button>
          </footer>
        </form>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.modal__fields {
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}
.modal-backdrop {
  position: fixed;
  inset: 0;
  background: var(--overlay);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  z-index: 100;
}

.modal {
  width: 100%;
  max-width: 560px;
  display: flex;
  flex-direction: column;
  padding: 20px;
}

.modal__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 16px;
}

.modal__head h2 {
  margin: 0;
  font-size: 18px;
}

.modal__close {
  background: none;
  border: none;
  color: var(--text-muted);
  font-size: 16px;
}

.modal__body {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.modal__grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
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

.field input,
.field select,
.field textarea {
  background: var(--input-bg);
  border: 1px solid var(--input-border);
  border-radius: 10px;
  color: var(--text);
  padding: 9px 12px;
  outline: none;
  text-transform: none;
  letter-spacing: normal;
  font-size: 14px;
  transition: border-color 0.2s, box-shadow 0.2s;
}

.field input:focus,
.field select:focus,
.field textarea:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px rgba(47, 224, 234, 0.16), 0 0 18px rgba(47, 224, 234, 0.22);
}

.ai-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  border: 1px dashed var(--border);
  border-radius: 12px;
  background: var(--bg-raised);
}

.ai-panel__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.ai-panel__head p {
  margin: 2px 0 0;
  font-size: 11px;
}

.ai-panel__result,
.ai-panel__duplicates {
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: 12px;
}

.ai-panel__result p,
.ai-panel__duplicates p {
  margin: 0;
}

.ai-panel__result ul,
.ai-panel__duplicates ul {
  margin: 0;
  padding-left: 16px;
}

.ai-panel__error {
  color: var(--danger);
  margin: 0;
  font-size: 12px;
}

.modal__foot {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 20px;
}

.modal-enter-active,
.modal-leave-active {
  transition: opacity 0.15s ease;
}

.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}
</style>