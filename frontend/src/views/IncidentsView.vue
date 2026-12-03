<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useIncidentsStore } from '@/stores/incidents'
import IncidentTable from '@/components/incidents/IncidentTable.vue'
import IncidentFormModal from '@/components/incidents/IncidentFormModal.vue'
import IncidentCard from '@/components/incidents/IncidentCard.vue'
import type { Incident, IncidentInput } from '@backend/types'
import { useAuth } from '@/composables/useAuth'

const store = useIncidentsStore()
const { isLicenseReadOnly } = useAuth()

const showForm = ref(false)
const selected = ref<Incident | null>(null)
const editing = ref<Incident | null>(null)
const error = ref<string | null>(null)

onMounted(() => {
  store.fetchIncidents()
  store.fetchReferences()
})

function openCreate() {
  editing.value = null
  showForm.value = true
}

function openEdit(incident: Incident) {
  editing.value = incident
  showForm.value = true
}

async function handleSave(data: IncidentInput, id?: string) {
  error.value = null
  try {
    if (id) {
      await store.update(id, data)
    } else {
      await store.addIncident(data)
    }
    showForm.value = false
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'No se pudo guardar la incidencia.'
  }
}
</script>

<template>
  <div>
    <header class="page-header">
      <div>
        <h1>Incidencias</h1>
        <p class="text-muted">{{ store.openCount }} abiertas · {{ store.incidents.length }} totales</p>
      </div>
      <div class="page-header__actions">
        <button class="btn" :disabled="isLicenseReadOnly" @click="openCreate">+ Nueva incidencia</button>
      </div>
    </header>

    <p v-if="error" class="card incidents__error" role="alert">{{ error }}</p>

    <IncidentTable :incidents="store.filteredIncidents" @select="openEdit" />

    <IncidentFormModal
      :show="showForm"
      :incident="editing"
      :busy="store.loading"
      :zones="store.zones"
      :staff="store.staff"
      @save="handleSave"
      @close="showForm = false"
    />

    <Teleport to="body">
      <div v-if="selected" class="modal-backdrop" @click.self="selected = null">
        <div class="card modal-detail">
          <IncidentCard :incident="selected" />
          <button class="btn btn--ghost" @click="selected = null">Cerrar</button>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.incidents__error {
  margin: 0 0 12px;
  padding: 12px 14px;
  color: var(--danger);
  border-color: rgba(255, 122, 136, 0.45);
  font-size: 13px;
}

.modal-backdrop {
  position: fixed;
  inset: 0;
  background: var(--overlay);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 100;
}

.modal-detail {
  width: 100%;
  max-width: 480px;
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.modal-detail .btn {
  align-self: flex-end;
}
</style>