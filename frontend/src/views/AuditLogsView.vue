<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { getAuditLogs, getOrganizations, type AuditLogFilters } from '@backend/api/superadminApi'
import type { AuditLog, Organization } from '@backend/types'

const organizations = ref<Organization[]>([])
const logs = ref<AuditLog[]>([])
const total = ref(0)
const page = ref(1)
const pageSize = 50
const selected = ref<AuditLog | null>(null)
const loading = ref(true)
const exporting = ref(false)
const error = ref<string | null>(null)

const filters = reactive({
  organizationId: '',
  userId: '',
  tableName: '',
  action: '' as '' | 'INSERT' | 'UPDATE' | 'DELETE',
  from: '',
  to: '',
})

const pageCount = computed(() => Math.max(1, Math.ceil(total.value / pageSize)))
const differences = computed(() => {
  if (!selected.value) return []
  const before = selected.value.oldData ?? {}
  const after = selected.value.newData ?? {}
  const keys = new Set([...Object.keys(before), ...Object.keys(after)])
  return [...keys]
    .filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]))
    .map((key) => ({ key, before: before[key], after: after[key] }))
})

onMounted(async () => {
  try {
    organizations.value = await getOrganizations()
    await load()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'No se pudo cargar la bitácora.'
    loading.value = false
  }
})

function currentFilters(): AuditLogFilters {
  return {
    organizationId: filters.organizationId || null,
    userId: filters.userId.trim() || null,
    tableName: filters.tableName.trim() || null,
    action: filters.action || null,
    from: filters.from || null,
    to: filters.to || null,
  }
}

async function load(nextPage = 1) {
  error.value = null
  if (filters.from && filters.to && filters.from > filters.to) {
    error.value = 'La fecha inicial debe ser anterior a la fecha final.'
    return
  }
  loading.value = true
  try {
    const result = await getAuditLogs(currentFilters(), nextPage, pageSize)
    logs.value = result.logs
    total.value = result.total
    page.value = result.page
    selected.value = null
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'No se pudo cargar la bitácora.'
  } finally {
    loading.value = false
  }
}

function formatDate(value: string): string {
  return new Date(value).toLocaleString('es-ES')
}

function subject(log: AuditLog): string {
  const record = log.newData ?? log.oldData
  if (!record) return log.recordId ?? '—'
  if (log.tableName === 'profiles') {
    const name = record.full_name
    if (typeof name === 'string') return name
  }
  const label = record.title ?? record.name ?? record.code ?? record.slug
  return label ? `${String(label)} (${log.recordId ?? 'sin ID'})` : log.recordId ?? '—'
}

function actionClass(action: string): string {
  if (action === 'INSERT') return 'audit--insert'
  if (action === 'DELETE') return 'audit--delete'
  return 'audit--update'
}

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[\t\r\n ]*[=+\-@]/.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

async function exportCsv() {
  exporting.value = true
  error.value = null
  try {
    const rows: AuditLog[] = []
    let exportPage = 1
    let count = 0
    do {
      const result = await getAuditLogs(currentFilters(), exportPage, 100)
      rows.push(...result.logs)
      count = result.total
      exportPage += 1
    } while (rows.length < count)

    const header = ['Fecha', 'Universidad', 'Usuario', 'Acción', 'Tabla', 'Sobre qué', 'ID']
    const content = [
      header,
      ...rows.map((log) => [
        log.createdAt,
        log.organizationName ?? 'Global',
        log.userName ?? '',
        log.action,
        log.tableName,
        subject(log),
        log.recordId ?? '',
      ]),
    ]
      .map((row) => row.map(csvCell).join(','))
      .join('\r\n')

    const blob = new Blob([`\uFEFF${content}`], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'centinela-auditoria.csv'
    link.click()
    URL.revokeObjectURL(url)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'No se pudo exportar la bitácora.'
  } finally {
    exporting.value = false
  }
}
</script>

<template>
  <div class="audit">
    <header class="page-header">
      <div>
        <h1>Auditoría</h1>
        <p class="text-muted">Bitácora global de acciones: quién, qué, cuándo y sobre quién.</p>
      </div>
      <button class="btn btn--ghost" type="button" :disabled="exporting || loading" @click="exportCsv">
        {{ exporting ? 'Exportando...' : 'Exportar CSV' }}
      </button>
    </header>

    <form class="card audit__filters" @submit.prevent="load(1)">
      <label class="field">
        <span>Universidad</span>
        <select v-model="filters.organizationId">
          <option value="">Todas</option>
          <option v-for="org in organizations" :key="org.id" :value="org.id">{{ org.name }}</option>
        </select>
      </label>
      <label class="field">
        <span>ID de quien hizo la acción</span>
        <input v-model.trim="filters.userId" autocomplete="off" />
      </label>
      <label class="field">
        <span>Tabla</span>
        <input v-model.trim="filters.tableName" placeholder="incidents, profiles..." />
      </label>
      <label class="field">
        <span>Acción</span>
        <select v-model="filters.action">
          <option value="">Todas</option>
          <option value="INSERT">Alta</option>
          <option value="UPDATE">Actualización</option>
          <option value="DELETE">Baja</option>
        </select>
      </label>
      <label class="field">
        <span>Desde</span>
        <input v-model="filters.from" type="date" />
      </label>
      <label class="field">
        <span>Hasta</span>
        <input v-model="filters.to" type="date" />
      </label>
      <button class="btn audit__apply" type="submit" :disabled="loading">
        {{ loading ? 'Cargando...' : 'Aplicar filtros' }}
      </button>
    </form>

    <p v-if="error" class="audit__error" role="alert">{{ error }}</p>

    <section class="card audit__card">
      <div class="audit__table-wrap">
        <table class="audit__table">
          <thead>
            <tr>
              <th>Fecha</th><th>Universidad</th><th>Quién</th><th>Acción</th><th>Tabla</th><th>Sobre qué</th><th></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="log in logs" :key="log.id">
              <td class="text-muted">{{ formatDate(log.createdAt) }}</td>
              <td>{{ log.organizationName ?? 'Global' }}</td>
              <td>{{ log.userName ?? 'Usuario eliminado / sistema' }}</td>
              <td><span class="audit__action" :class="actionClass(log.action)">{{ log.action }}</span></td>
              <td><code>{{ log.tableName }}</code></td>
              <td class="audit__subject">{{ subject(log) }}</td>
              <td>
                <button class="btn btn--ghost btn--small" type="button" @click="selected = log">
                  Ver cambios
                </button>
              </td>
            </tr>
            <tr v-if="loading"><td colspan="7" class="text-muted">Cargando auditoría...</td></tr>
            <tr v-else-if="logs.length === 0"><td colspan="7" class="text-muted">No hay registros con estos filtros.</td></tr>
          </tbody>
        </table>
      </div>
      <footer class="audit__pagination">
        <span class="text-muted">{{ total }} registros · Página {{ page }} de {{ pageCount }}</span>
        <div>
          <button class="btn btn--ghost btn--small" type="button" :disabled="loading || page <= 1" @click="load(page - 1)">Anterior</button>
          <button class="btn btn--ghost btn--small" type="button" :disabled="loading || page >= pageCount" @click="load(page + 1)">Siguiente</button>
        </div>
      </footer>
    </section>

    <section v-if="selected" class="card audit__detail" aria-live="polite">
      <header>
        <div>
          <h2>Cambios en {{ selected.tableName }}</h2>
          <p class="text-muted">{{ formatDate(selected.createdAt) }} · {{ selected.userName ?? 'Usuario eliminado / sistema' }}</p>
        </div>
        <button class="btn btn--ghost btn--small" type="button" @click="selected = null">Cerrar detalle</button>
      </header>
      <p v-if="!differences.length" class="text-muted">No hay campos modificados para mostrar.</p>
      <div v-else class="audit__diff-wrap">
        <table class="audit__table">
          <thead><tr><th>Campo</th><th>Antes</th><th>Después</th></tr></thead>
          <tbody>
            <tr v-for="change in differences" :key="change.key">
              <th scope="row">{{ change.key }}</th>
              <td><pre>{{ change.before === undefined ? '—' : JSON.stringify(change.before, null, 2) }}</pre></td>
              <td><pre>{{ change.after === undefined ? '—' : JSON.stringify(change.after, null, 2) }}</pre></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>

<style scoped>
.audit {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.page-header,
.audit__detail header,
.audit__pagination {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
}

.page-header h1,
.audit__detail h2 {
  margin: 0;
  font-size: 24px;
}

.audit__filters {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  align-items: end;
  gap: 12px;
  padding: 16px;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
  color: var(--text-muted);
}

.field input,
.field select {
  min-width: 0;
  padding: 9px 11px;
  border: 1px solid var(--input-border);
  border-radius: 8px;
  color: var(--text);
  background: var(--input-bg);
}

.audit__apply {
  white-space: nowrap;
}

.audit__card,
.audit__detail {
  padding: 16px;
}

.audit__table-wrap,
.audit__diff-wrap {
  overflow: auto;
}

.audit__table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.audit__table th,
.audit__table td {
  padding: 10px 12px;
  border-bottom: 1px solid var(--border);
  text-align: left;
  vertical-align: top;
}

.audit__table thead th {
  color: var(--text-muted);
  font-size: 11px;
  text-transform: uppercase;
}

.audit__action {
  font-weight: 700;
  font-size: 11px;
}

.audit--insert { color: var(--success); }
.audit--update { color: var(--warning); }
.audit--delete { color: var(--danger); }
.audit__subject { max-width: 260px; overflow-wrap: anywhere; }
.audit__error { color: var(--danger); }
.audit__pagination { align-items: center; padding-top: 12px; }
.audit__pagination div { display: flex; gap: 8px; }
.audit__detail header { align-items: center; margin-bottom: 12px; }
.audit__detail h2 { font-size: 18px; }
.audit__detail p { margin: 4px 0 0; }
.audit__diff-wrap pre { max-width: 420px; white-space: pre-wrap; overflow-wrap: anywhere; margin: 0; }

</style>
