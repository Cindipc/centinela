// =========================================================
// Configuración del mapa del campus (MapLibre GL JS, sin token).
// El centro por defecto es fácil de cambiar: ajusta CAMPUS_CENTER.
// =========================================================
import type { IncidentPriority } from '../types'

/** Centro por defecto: Universidad Tecnológica del Poniente (Maxcanú, Yucatán). */
export const CAMPUS_CENTER = { lat: 20.5873, lng: -90.0036 }

export const DEFAULT_ZOOM = 15
export const FOCUS_ZOOM = 17

/** Estilos vectoriales públicos de CARTO (no requieren token). */
export const MAP_STYLES = {
  dark: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
  light: 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json',
} as const

/** Teselas ráster de satélite (Esri World Imagery). */
export const SATELLITE_TILES =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
export const SATELLITE_ATTRIBUTION = 'Tiles © Esri'

/** Colores de incidencia por prioridad (paleta Centinela). */
export const PRIORITY_COLORS: Record<IncidentPriority, string> = {
  critical: '#ff5468',
  high: '#ff9f43',
  medium: '#2fe0ea',
  low: '#8d979f',
}

export const PANIC_COLOR = '#ff2d55'
export const ZONE_COLOR = '#14a9b8'
export const ZONE_STROKE_COLOR = '#2fe0ea'

/** Identificadores de fuentes y capas (se re-registran al cambiar de estilo). */
export const MAP_SOURCES = {
  zones: 'cent-zones',
  incidents: 'cent-incidents',
  riskZones: 'risk-zones',
} as const

export const MAP_LAYERS = {
  zonesCircle: 'cent-zones-circle',
  zonesLabel: 'cent-zones-label',
  incClusters: 'cent-inc-clusters',
  incClusterCount: 'cent-inc-cluster-count',
  incPoints: 'cent-inc-points',
  incHeatmap: 'cent-inc-heatmap',
  riskFill: 'risk-zones-fill',
  riskLine: 'risk-zones-line',
} as const

/** Colores por nivel de riesgo de la IA. */
export const RISK_COLORS = {
  low: '#3fd0ff',
  medium: '#ffd23f',
  high: '#ff8a3d',
  critical: '#ff3b4e',
} as const

/** Grupos de capas que el usuario puede encender/apagar. */
export type MapLayerGroup = 'zones' | 'incidents' | 'heat' | 'panics' | 'riskZones'

export interface LayerVisibility extends Record<MapLayerGroup, boolean> {}

export const DEFAULT_LAYER_VISIBILITY: LayerVisibility = {
  zones: true,
  incidents: true,
  heat: false,
  panics: true,
  riskZones: true,
}
