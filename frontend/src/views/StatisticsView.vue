<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { strToU8, zipSync } from 'fflate'
import { getIncidentStatistics } from '@backend/api/statisticsApi'
import { getDepartments, getZones } from '@backend/api/zonesApi'
import { useAuth } from '@/composables/useAuth'
import type { Department, IncidentStatistics, IncidentStatus, IncidentType, Zone } from '@backend/types'

const { context } = useAuth()
const departments = ref<Department[]>([])
const zones = ref<Zone[]>([])
const statistics = ref<IncidentStatistics | null>(null)
const loading = ref(false)
const exporting = ref(false)
const error = ref<string | null>(null)

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10)
}

const filters = reactive({
  from: isoDate(new Date(Date.now() - 29 * 86_400_000)),
  to: isoDate(new Date()),
  type: '' as IncidentType | '',
  departmentId: '',
  zoneId: '',
  status: '' as IncidentStatus | '',
  groupBy: 'day' as 'day' | 'week' | 'month',
})

const distributions = computed(() => {
  if (!statistics.value) return []
  return [
    { title: 'Incidencias por tipo', items: statistics.value.byType },
    { title: 'Por prioridad', items: statistics.value.byPriority },
    { title: 'Por zona', items: statistics.value.byZone },
    { title: 'Por departamento', items: statistics.value.byDepartment },
  ]
})

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function columnName(index: number): string {
  let name = ''
  for (let value = index; value > 0; value = Math.floor((value - 1) / 26)) {
    name = String.fromCharCode(65 + ((value - 1) % 26)) + name
  }
  return name
}

function worksheetXml(rows: Array<Array<string | number>>): string {
  const content = rows.map((row, rowIndex) => {
    const cells = row.map((value, columnIndex) => {
      const ref = `${columnName(columnIndex + 1)}${rowIndex + 1}`
      if (typeof value === 'number' && Number.isFinite(value)) {
        return `<c r="${ref}"><v>${value}</v></c>`
      }
      return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(String(value))}</t></is></c>`
    }).join('')
    return `<row r="${rowIndex + 1}">${cells}</row>`
  }).join('')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${content}</sheetData></worksheet>`
}

function barWidth(count: number, items: Array<{ count: number }>): string {
  const maximum = Math.max(1, ...items.map((item) => item.count))
  return `${Math.max(3, (count / maximum) * 100)}%`
}

function formatMinutes(minutes: number | null): string {
  if (minutes === null) return 'Sin datos'
  if (minutes < 60) return `${Math.round(minutes)} min`
  const hours = Math.floor(minutes / 60)
  const remaining = Math.round(minutes % 60)
  return `${hours} h ${remaining} min`
}

async function load() {
  error.value = null
  if (filters.from > filters.to) {
    error.value = 'La fecha inicial debe ser anterior a la fecha final.'
    return
  }
  const organizationId = context.value?.organizationId
  if (!organizationId) {
    error.value = 'No se encontró la universidad activa de esta sesión.'
    return
  }
  loading.value = true
  try {
    statistics.value = await getIncidentStatistics({ ...filters, organizationId })
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'No se pudieron cargar las estadísticas.'
  } finally {
    loading.value = false
  }
}

onMounted(async () => {
  try {
    const [departmentList, zoneList] = await Promise.all([getDepartments(), getZones()])
    departments.value = departmentList
    zones.value = zoneList
    await load()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'No se pudieron cargar los filtros.'
  }
})

async function exportExcel() {
  if (!statistics.value) return
  const data = statistics.value
  const metrics = [
    ['Indicador', 'Resultado'],
    ['Periodo', `${data.from} — ${data.to}`],
    ['Generado', new Date(data.generatedAt).toLocaleString('es-ES')],
    ['Total de incidencias', data.metrics.total],
    ['Pendientes', data.metrics.pending],
    ['En atención', data.metrics.inAttention],
    ['Resueltas', data.metrics.resolved],
    ['Tiempo promedio de respuesta (min)', data.metrics.averageResponseMinutes ?? 'Sin datos'],
    ['Tiempo promedio de resolución (min)', data.metrics.averageResolutionMinutes ?? 'Sin datos'],
  ]
  const overview: Array<Array<string | number>> = [['Categoría', 'Elemento', 'Cantidad']]
  for (const [name, items] of [
    ['Tipo', data.byType],
    ['Prioridad', data.byPriority],
    ['Zona', data.byZone],
    ['Departamento', data.byDepartment],
  ] as const) {
    for (const item of items) overview.push([name, item.label, item.count])
  }
  const trend = [['Periodo', 'Incidencias'], ...data.overTime.map((item) => [item.label, item.count])]
  exporting.value = true
  try {
    const sheets = [
      { name: 'Indicadores', path: 'sheet1.xml', rows: metrics },
      { name: 'Distribucion', path: 'sheet2.xml', rows: overview },
      { name: 'Evolucion', path: 'sheet3.xml', rows: trend },
    ]
    const sheetOverrides = sheets.map((sheet) =>
      `<Override PartName="/xl/worksheets/${sheet.path}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    ).join('')
    const sheetEntries = sheets.map((sheet, index) =>
      `<sheet name="${sheet.name}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`
    ).join('')
    const relationships = sheets.map((sheet, index) =>
      `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/${sheet.path}"/>`
    ).join('')
    const files: Record<string, Uint8Array> = {
      '[Content_Types].xml': strToU8(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheetOverrides}</Types>`
      ),
      '_rels/.rels': strToU8(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'
      ),
      'xl/workbook.xml': strToU8(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheetEntries}</sheets></workbook>`
      ),
      'xl/_rels/workbook.xml.rels': strToU8(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relationships}</Relationships>`
      ),
    }
    for (let index = 0; index < sheets.length; index += 1) {
      files[`xl/worksheets/${sheets[index].path}`] = strToU8(worksheetXml(sheets[index].rows))
    }
    const buffer = zipSync(files, { level: 6 })
    const blob = new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `centinela-estadisticas-${data.from}-${data.to}.xlsx`
    link.click()
    URL.revokeObjectURL(url)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'No se pudo generar el archivo Excel.'
  } finally {
    exporting.value = false
  }
}

async function exportPdf() {
  if (!statistics.value) return
  const data = statistics.value
  exporting.value = true
  try {
    const { jsPDF } = await import('jspdf')
    const pdf = new jsPDF()
    let y = 18
    pdf.setFontSize(18)
    pdf.text('Estadísticas de incidencias', 14, y)
    y += 9
    pdf.setFontSize(10)
    pdf.text(`Periodo: ${data.from} — ${data.to}`, 14, y)
    y += 6
    pdf.text(`Generado: ${new Date(data.generatedAt).toLocaleString('es-ES')}`, 14, y)
    y += 10
    const lines = [
      `Total: ${data.metrics.total}`,
      `Pendientes: ${data.metrics.pending}`,
      `En atención: ${data.metrics.inAttention}`,
      `Resueltas: ${data.metrics.resolved}`,
      `Tiempo promedio de respuesta: ${formatMinutes(data.metrics.averageResponseMinutes)}`,
      `Tiempo promedio de resolución: ${formatMinutes(data.metrics.averageResolutionMinutes)}`,
    ]
    for (const line of lines) {
      pdf.text(line, 14, y)
      y += 6
    }
    y += 3
    for (const group of distributions.value) {
      if (y > 270) {
        pdf.addPage()
        y = 18
      }
      pdf.setFontSize(12)
      pdf.text(group.title, 14, y)
      y += 7
      pdf.setFontSize(9)
      for (const item of group.items) {
        if (y > 280) {
          pdf.addPage()
          y = 18
        }
        const line = `${item.label}: ${item.count}`
        pdf.text(line.slice(0, 100), 18, y)
        y += 5
      }
      y += 3
    }
    pdf.save(`centinela-estadisticas-${data.from}-${data.to}.pdf`)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'No se pudo generar el archivo PDF.'
  } finally {
    exporting.value = false
  }
}
</script>

<template>
  <div class="statistics">
    <header class="page-header">
      <div>
        <h1>Estadísticas</h1>
        <p class="text-muted">Indicadores calculados a partir de las incidencias de tu universidad.</p>
      </div>
      <div class="page-header__actions">
        <button class="btn btn--ghost" type="button" :disabled="!statistics || exporting" @click="exportPdf">Descargar PDF</button>
        <button class="btn" type="button" :disabled="!statistics || exporting" @click="exportExcel">
          {{ exporting ? 'Generando...' : 'Descargar Excel' }}
        </button>
      </div>
    </header>

    <form class="card statistics__filters" @submit.prevent="load">
      <label class="field"><span>Desde</span><input v-model="filters.from" type="date" required /></label>
      <label class="field"><span>Hasta</span><input v-model="filters.to" type="date" required /></label>
      <label class="field">
        <span>Tipo</span>
        <select v-model="filters.type">
          <option value="">Todos</option><option value="seguridad">Seguridad</option><option value="equipo">Equipo</option>
        </select>
      </label>
      <label class="field">
        <span>Departamento</span>
        <select v-model="filters.departmentId">
          <option value="">Todos</option><option v-for="department in departments" :key="department.id" :value="department.id">
            {{ department.name }}
          </option>
        </select>
      </label>
      <label class="field">
        <span>Zona</span>
        <select v-model="filters.zoneId">
          <option value="">Todas</option><option v-for="zone in zones" :key="zone.id" :value="zone.id">{{ zone.name }}</option>
        </select>
      </label>
      <label class="field">
        <span>Estado</span>
        <select v-model="filters.status">
          <option value="">Todos</option>
          <option value="reportado">Reportado</option><option value="asignado">Asignado</option>
          <option value="en_atencion">En atención</option><option value="resuelto">Resuelto</option>
        </select>
      </label>
      <label class="field">
        <span>Periodo de evolución</span>
        <select v-model="filters.groupBy">
          <option value="day">Diario</option><option value="week">Semanal</option><option value="month">Mensual</option>
        </select>
      </label>
      <button class="btn statistics__apply" type="submit" :disabled="loading">
        {{ loading ? 'Consultando...' : 'Aplicar filtros' }}
      </button>
    </form>

    <p v-if="error" class="statistics__error" role="alert">{{ error }}</p>
    <p v-if="loading" class="text-muted">Consultando datos reales de Supabase...</p>

    <template v-if="statistics">
      <section class="statistics__metrics">
        <article class="card statistics__metric"><span>Total</span><strong>{{ statistics.metrics.total }}</strong></article>
        <article class="card statistics__metric"><span>Pendientes</span><strong>{{ statistics.metrics.pending }}</strong></article>
        <article class="card statistics__metric"><span>En atención</span><strong>{{ statistics.metrics.inAttention }}</strong></article>
        <article class="card statistics__metric"><span>Resueltas</span><strong>{{ statistics.metrics.resolved }}</strong></article>
        <article class="card statistics__metric"><span>Respuesta promedio</span><strong>{{ formatMinutes(statistics.metrics.averageResponseMinutes) }}</strong></article>
        <article class="card statistics__metric"><span>Resolución promedio</span><strong>{{ formatMinutes(statistics.metrics.averageResolutionMinutes) }}</strong></article>
      </section>

      <section class="statistics__charts">
        <article v-for="group in distributions" :key="group.title" class="card statistics__chart">
          <h2>{{ group.title }}</h2>
          <p v-if="group.items.length === 0" class="text-muted">Sin datos para este periodo.</p>
          <div v-for="item in group.items" :key="item.label" class="statistics__bar-row">
            <span class="statistics__bar-label">{{ item.label }}</span>
            <span class="statistics__bar-track"><span class="statistics__bar" :style="{ width: barWidth(item.count, group.items) }"></span></span>
            <strong>{{ item.count }}</strong>
          </div>
        </article>
        <article class="card statistics__chart statistics__trend">
          <h2>Evolución {{ filters.groupBy === 'day' ? 'diaria' : filters.groupBy === 'week' ? 'semanal' : 'mensual' }}</h2>
          <p v-if="statistics.overTime.length === 0" class="text-muted">Sin datos para este periodo.</p>
          <div v-for="item in statistics.overTime" :key="item.label" class="statistics__bar-row">
            <span class="statistics__bar-label">{{ item.label }}</span>
            <span class="statistics__bar-track"><span class="statistics__bar" :style="{ width: barWidth(item.count, statistics.overTime) }"></span></span>
            <strong>{{ item.count }}</strong>
          </div>
        </article>
      </section>
      <p class="text-muted statistics__generated">Generado {{ new Date(statistics.generatedAt).toLocaleString('es-ES') }}</p>
    </template>
  </div>
</template>

<style scoped>
.statistics { display: flex; flex-direction: column; gap: 16px; }
.statistics__filters { padding: 16px; display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; align-items: end; }
.field { display: flex; flex-direction: column; gap: 6px; color: var(--text-muted); font-size: 12px; }
.field input, .field select { min-width: 0; padding: 9px 10px; border-radius: 8px; border: 1px solid var(--input-border); color: var(--text); background: var(--input-bg); }
.statistics__apply { min-height: 38px; }
.statistics__error { margin: 0; color: var(--danger); }
.statistics__metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(165px, 1fr)); gap: 12px; }
.statistics__metric { padding: 16px; display: flex; flex-direction: column; gap: 8px; color: var(--text-muted); font-size: 12px; }
.statistics__metric strong { color: var(--text); font-size: 22px; }
.statistics__charts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.statistics__chart { padding: 16px; min-width: 0; }
.statistics__chart h2 { margin: 0 0 14px; font-size: 15px; }
.statistics__bar-row { display: grid; grid-template-columns: minmax(80px, 1fr) minmax(70px, 2fr) 32px; align-items: center; gap: 10px; margin: 9px 0; font-size: 12px; }
.statistics__bar-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.statistics__bar-track { height: 8px; border-radius: 999px; background: var(--bg-raised); overflow: hidden; }
.statistics__bar { display: block; height: 100%; background: var(--accent); border-radius: inherit; }
.statistics__trend { grid-column: 1 / -1; }
.statistics__generated { margin: 0; text-align: right; font-size: 11px; }
@media (max-width: 700px) { .statistics__charts { grid-template-columns: 1fr; } .statistics__trend { grid-column: auto; } }
</style>
