<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { getLicenseUsage } from '@backend/api/organizationsApi'
import type { LicenseUsage } from '@backend/types'

const usage = ref<LicenseUsage | null>(null)
const loading = ref(true)
const error = ref<string | null>(null)

onMounted(async () => {
  try {
    usage.value = await getLicenseUsage()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'No se pudo consultar la licencia.'
  } finally {
    loading.value = false
  }
})

const userLimitReached = () =>
  usage.value?.maxUsers !== null &&
  usage.value?.maxUsers !== undefined &&
  usage.value.userCount >= usage.value.maxUsers

const zoneLimitReached = () =>
  usage.value?.maxZones !== null &&
  usage.value?.maxZones !== undefined &&
  usage.value.zoneCount >= usage.value.maxZones
</script>

<template>
  <section class="card license-usage" aria-labelledby="license-usage-title">
    <header>
      <div>
        <h2 id="license-usage-title">Mi licencia</h2>
        <p v-if="usage" class="text-muted">
          {{ usage.plan ?? 'Sin plan' }} · {{ usage.status }}
          <span v-if="usage.endDate">· vence {{ usage.endDate }}</span>
        </p>
      </div>
      <span v-if="usage" class="badge">{{ usage.status }}</span>
    </header>

    <p v-if="loading" class="text-muted">Consultando uso...</p>
    <p v-else-if="error" class="license-usage__error" role="alert">{{ error }}</p>
    <div v-else-if="usage" class="license-usage__limits">
      <div class="license-usage__limit">
        <div>
          <span>Usuarios</span>
          <strong>{{ usage.userCount }} / {{ usage.maxUsers ?? '—' }}</strong>
        </div>
        <progress
          :value="usage.userCount"
          :max="usage.maxUsers || 1"
          :aria-label="`Usuarios: ${usage.userCount} de ${usage.maxUsers ?? 'sin límite definido'}`"
        />
        <span v-if="usage.maxUsers !== null && usage.userCount >= usage.maxUsers" class="text-muted">
          Cupo alcanzado; no se pueden crear más usuarios.
        </span>
        <button
          v-if="userLimitReached()"
          class="btn btn--ghost btn--small"
          type="button"
          disabled
          aria-describedby="license-users-limit"
        >
          Límite alcanzado
        </button>
        <router-link v-else class="btn btn--ghost btn--small" to="/configuracion/usuarios">
          Crear usuario
        </router-link>
        <span id="license-users-limit" class="sr-only">
          No se pueden crear usuarios porque se alcanzó el cupo de la licencia.
        </span>
      </div>
      <div class="license-usage__limit">
        <div>
          <span>Zonas</span>
          <strong>{{ usage.zoneCount }} / {{ usage.maxZones ?? '—' }}</strong>
        </div>
        <progress
          :value="usage.zoneCount"
          :max="usage.maxZones || 1"
          :aria-label="`Zonas: ${usage.zoneCount} de ${usage.maxZones ?? 'sin límite definido'}`"
        />
        <span v-if="usage.maxZones !== null && usage.zoneCount >= usage.maxZones" class="text-muted">
          Cupo alcanzado; no se pueden crear más zonas.
        </span>
        <button v-if="zoneLimitReached()" class="btn btn--ghost btn--small" type="button" disabled>
          Límite alcanzado
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.license-usage {
  display: grid;
  gap: 14px;
  padding: 18px;
}

.license-usage header,
.license-usage__limit > div {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.license-usage h2,
.license-usage p {
  margin: 0;
}

.license-usage h2 {
  font-size: 16px;
}

.license-usage__limits {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 18px;
}

.license-usage__limit {
  display: grid;
  gap: 8px;
}

.license-usage__limit strong {
  font-variant-numeric: tabular-nums;
}

.license-usage progress {
  width: 100%;
  accent-color: var(--accent);
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

.license-usage__error {
  color: var(--danger);
}
</style>
