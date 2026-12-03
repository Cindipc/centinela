<script setup lang="ts">
import type { DispatchSuggestion, Incident, IncidentGroup, PatternSummary, RiskZone } from '@backend/types'

const props = defineProps<{
  riskZones: RiskZone[]
  patterns: PatternSummary
  groups: IncidentGroup[]
  dispatch: DispatchSuggestion[]
  incidents: Incident[]
  canAssign: boolean
}>()

defineEmits<{
  (e: 'focus-risk', zone: RiskZone): void
  (e: 'apply', incidentId: string, staffId: string): void
  (e: 'select', incidentId: string): void
}>()

const maxHour = () => Math.max(1, ...props.patterns.byHour)
const code = (id: string) => props.incidents.find((i) => i.id === id)?.code ?? id.slice(0, 6)
const days = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']
</script>

<template>
  <section class="ins" aria-label="Análisis inteligente">
    <h3>Análisis IA</h3>

    <h4>Zonas de riesgo ({{ riskZones.length }})</h4>
    <p v-if="!riskZones.length" class="text-muted ins__hint">
      Aún no hay suficientes incidencias cercanas para detectar puntos calientes.
    </p>
    <ul class="ins__list">
      <li v-for="z in riskZones.slice(0, 5)" :key="z.id">
        <button type="button" @click="$emit('focus-risk', z)">
          <span class="badge" :class="`priority--${z.riskLevel}`">{{ z.riskLevel }}</span>
          <strong>{{ z.label }}</strong>
          <span class="text-muted">Pico: {{ z.peakHour ?? '—' }}:00 · {{ z.dominantType }}</span>
        </button>
      </li>
    </ul>

    <h4>Horario (todas las incidencias)</h4>
    <div class="ins__bars" role="img" :aria-label="`Hora pico: ${patterns.peakHour ?? 'sin datos'}`">
      <span
        v-for="(n, h) in patterns.byHour"
        :key="h"
        :style="{ height: `${(n / maxHour()) * 100}%` }"
        :title="`${h}:00 — ${n}`"
      />
    </div>
    <p class="text-muted ins__hint">
      Hora pico: {{ patterns.peakHour ?? '—' }}:00 · Día pico:
      {{ patterns.peakWeekday === null ? '—' : days[patterns.peakWeekday] }}
    </p>

    <h4>Reportes similares ({{ groups.length }})</h4>
    <ul class="ins__list">
      <li v-for="g in groups.slice(0, 4)" :key="g.id">
        <button type="button" @click="$emit('select', g.incidentIds[0])">
          <strong>{{ g.incidentIds.length }}× {{ g.sampleTitle }}</strong>
          <span class="text-muted">{{ g.zone ?? 'Sin zona' }} · {{ g.incidentIds.map(code).join(', ') }}</span>
        </button>
      </li>
    </ul>

    <h4>Atender primero</h4>
    <p v-if="!dispatch.length" class="text-muted ins__hint">Sin reportes pendientes de asignar.</p>
    <ol class="ins__list">
      <li v-for="d in dispatch.slice(0, 5)" :key="d.incidentId">
        <button type="button" @click="$emit('select', d.incidentId)">
          <strong>{{ code(d.incidentId) }} → {{ d.staffName }}</strong>
          <span class="text-muted">
            Urgencia {{ d.urgency }}<template v-if="d.etaMin"> · ~{{ d.etaMin }} min</template> · {{ d.reason }}
          </span>
        </button>
        <button
          v-if="canAssign"
          class="btn btn--ghost"
          type="button"
          @click="$emit('apply', d.incidentId, d.staffId)"
        >
          Asignar
        </button>
      </li>
    </ol>
  </section>
</template>

<style scoped>
.ins { display: flex; flex-direction: column; gap: 8px; }
.ins h3, .ins h4 { margin: 0; font-size: 12px; text-transform: uppercase; letter-spacing: 0.06em; }
.ins h4 { color: var(--text-muted); margin-top: 6px; }
.ins__hint { margin: 0; font-size: 12px; }
.ins__list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.ins__list li { display: flex; flex-direction: column; gap: 4px; border: 1px solid var(--border); border-radius: 8px; padding: 6px 8px; }
.ins__list li > button:first-child { background: none; border: 0; padding: 0; text-align: left; color: var(--text); cursor: pointer; display: flex; flex-direction: column; gap: 2px; font-size: 12px; }
.ins__bars { display: flex; align-items: flex-end; gap: 2px; height: 48px; }
.ins__bars span { flex: 1; background: var(--accent); min-height: 2px; border-radius: 2px 2px 0 0; }
</style>