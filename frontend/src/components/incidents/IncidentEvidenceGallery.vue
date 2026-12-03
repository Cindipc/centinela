<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { listEvidence } from '@backend/api/evidenceApi'
import type { IncidentEvidence } from '@backend/types'

const props = defineProps<{
  incidentId: string
  refreshKey?: string | number | null
}>()

const evidence = ref<IncidentEvidence[]>([])
const loading = ref(false)
const error = ref<string | null>(null)
let requestId = 0

async function load() {
  const current = ++requestId
  loading.value = true
  error.value = null
  try {
    const result = await listEvidence(props.incidentId)
    if (current === requestId) evidence.value = result
  } catch (cause) {
    if (current === requestId) {
      error.value = cause instanceof Error ? cause.message : 'No se pudo cargar la evidencia.'
    }
  } finally {
    if (current === requestId) loading.value = false
  }
}

onMounted(load)
watch(() => [props.incidentId, props.refreshKey], load)
</script>

<template>
  <section class="card evidence-gallery" aria-label="Evidencia fotográfica">
    <h3>Evidencias</h3>
    <p v-if="loading" class="text-muted">Cargando fotografías...</p>
    <p v-else-if="error" class="evidence-gallery__error" role="alert">{{ error }}</p>
    <p v-else-if="evidence.length === 0" class="text-muted">Sin fotografías adjuntas.</p>
    <ul v-else class="evidence-gallery__grid">
      <li v-for="(item, index) in evidence" :key="item.id">
        <a v-if="item.url" :href="item.url" target="_blank" rel="noopener">
          <img :src="item.url" :alt="item.fileName || `Evidencia ${index + 1}`" />
        </a>
        <p v-if="item.caption">{{ item.caption }}</p>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.evidence-gallery {
  padding: 16px;
}

.evidence-gallery h3 {
  margin: 0 0 12px;
  font-size: 14px;
}

.evidence-gallery__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(110px, 1fr));
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.evidence-gallery__grid img {
  display: block;
  width: 100%;
  aspect-ratio: 4 / 3;
  object-fit: cover;
  border-radius: 8px;
  border: 1px solid var(--border);
}

.evidence-gallery__grid p {
  margin: 4px 0 0;
  font-size: 12px;
}

.evidence-gallery__error {
  margin: 0;
  color: var(--danger);
}
</style>
