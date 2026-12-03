<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { Map as MapLibreMap, Marker } from 'maplibre-gl'
import type { GeoPoint } from '@backend/types'
import { useTheme } from '@/composables/useTheme'
import { MAP_STYLES } from '@backend/config/map'

export interface MapPin {
  id: string
  position: GeoPoint
  label: string
  tone: 'critical' | 'warning' | 'info' | 'ok'
}

const props = defineProps<{
  pins: MapPin[]
  center?: GeoPoint
  zoom?: number
}>()

const container = ref<HTMLElement | null>(null)
const ready = ref(false)
const loadError = ref<string | null>(null)
const { theme } = useTheme()

let map: MapLibreMap | null = null
let markers: Marker[] = []
let maplibre: typeof import('maplibre-gl') | null = null

const TONE_COLORS: Record<MapPin['tone'], string> = {
  critical: '#ff7a88',
  warning: '#f5c26b',
  info: '#2fe0ea',
  ok: '#55e0b0',
}

function clearMarkers() {
  markers.forEach((marker) => marker.remove())
  markers = []
}

function drawPins() {
  const sdk = maplibre
  if (!map || !sdk) return
  clearMarkers()
  props.pins.forEach((pin) => {
    const element = document.createElement('button')
    element.type = 'button'
    element.className = 'map-pin'
    element.style.background = TONE_COLORS[pin.tone]
    element.style.color = TONE_COLORS[pin.tone]
    element.title = pin.label
    element.setAttribute('aria-label', pin.label)
    element.addEventListener('click', () =>
      map?.flyTo({ center: [pin.position.lng, pin.position.lat], zoom: 16 })
    )
    markers.push(new sdk.Marker({ element }).setLngLat([pin.position.lng, pin.position.lat]).addTo(map!))
  })
}

onMounted(async () => {
  if (!container.value) return
  try {
    const [sdk] = await Promise.all([
      import('maplibre-gl'),
      import('maplibre-gl/dist/maplibre-gl.css'),
    ])
    if (!container.value) return
    maplibre = sdk
    const start: [number, number] = props.center ? [props.center.lng, props.center.lat] : [-90.0036, 20.5873]
    map = new sdk.Map({
      container: container.value,
      style: MAP_STYLES[theme.value],
      center: start,
      zoom: props.zoom ?? 15,
    })
    map.addControl(new sdk.NavigationControl({ showCompass: false }))
    map.on('load', () => {
      ready.value = true
      drawPins()
    })
  } catch (cause) {
    loadError.value = cause instanceof Error ? cause.message : 'No se pudo cargar el mapa.'
  }
})

onBeforeUnmount(() => {
  clearMarkers()
  map?.remove()
  map = null
})

watch(
  () => props.pins,
  () => {
    if (ready.value) drawPins()
  },
  { deep: true }
)

watch(theme, (value) => {
  map?.setStyle(MAP_STYLES[value])
})
</script>

<template>
  <div class="map">
    <div ref="container" class="map__canvas"></div>
    <div v-if="loadError" class="map__state card" role="alert">
      <p class="map__state-title">No se pudo cargar el mapa</p>
      <p class="text-muted">{{ loadError }}</p>
    </div>
    <div v-else-if="!ready" class="map__state card">
      <p class="map__state-title">Cargando mapa…</p>
    </div>
  </div>
</template>

<style scoped>
.map {
  position: relative;
  border-radius: var(--radius);
  overflow: hidden;
  border: 1px solid var(--border);
  min-height: 380px;
  background: var(--bg-raised);
  box-shadow: var(--shadow-card);
}

.map__canvas {
  position: absolute;
  inset: 0;
}

.map__state {
  position: absolute;
  inset: 0;
  z-index: 2;
  display: flex;
  flex-direction: column;
  gap: 6px;
  align-items: center;
  justify-content: center;
  padding: 24px;
  text-align: center;
}

.map__state p {
  margin: 0;
  font-size: 13px;
}

.map__state-title {
  font-size: 16px;
  font-weight: 600;
}

:deep(.map-pin) {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  border: 2px solid rgba(232, 236, 239, 0.85);
  cursor: pointer;
  box-shadow: 0 0 12px currentColor, 0 2px 8px rgba(0, 0, 0, 0.5);
}
</style>
