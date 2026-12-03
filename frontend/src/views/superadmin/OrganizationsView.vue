<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import {
  getLicenses,
  getOrganizations,
  updateOrganization,
} from '@backend/api/organizationsApi'
import { createOrganizationWithLicense } from '@backend/api/superadminApi'
import type { License, Organization } from '@backend/types'

const organizations = ref<Organization[]>([])
const licenses = ref<License[]>([])
const loading = ref(true)
const creating = ref(false)
const updatingId = ref<string | null>(null)
const error = ref<string | null>(null)
const notice = ref<string | null>(null)
const editingId = ref<string | null>(null)
const editingForm = reactive({
  name: '',
  slug: '',
  address: '',
  centerLat: '',
  centerLng: '',
})

const form = reactive({
  name: '',
  slug: '',
  address: '',
  centerLat: '',
  centerLng: '',
  plan: 'Institucional',
  startDate: new Date().toISOString().slice(0, 10),
  endDate: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
  maxUsers: 100,
  maxZones: 20,
  adminName: '',
  adminEmail: '',
  adminPassword: '',
  adminPhone: '',
})

onMounted(load)

async function load() {
  loading.value = true
  error.value = null
  try {
    const [orgList, licenseList] = await Promise.all([getOrganizations(), getLicenses()])
    organizations.value = orgList
    licenses.value = licenseList
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'No se pudieron cargar las universidades.'
  } finally {
    loading.value = false
  }
}

const licenseByOrg = computed(() => {
  const map = new Map<string, License>()
  for (const license of licenses.value) {
    if (!map.has(license.organizationId)) map.set(license.organizationId, license)
  }
  return map
})

async function submitOrganization() {
  error.value = null
  notice.value = null
  if (!form.name.trim() || !form.adminName.trim() || !form.adminEmail.trim()) {
    error.value = 'Completa el nombre de la universidad y los datos del administrador.'
    return
  }
  if (form.adminPassword.length < 8) {
    error.value = 'La contraseña temporal debe tener al menos 8 caracteres.'
    return
  }
  if (form.endDate < form.startDate || form.startDate > new Date().toISOString().slice(0, 10)) {
    error.value = 'La licencia debe tener fechas válidas y estar activa al crear el administrador.'
    return
  }
  creating.value = true
  try {
    const result = await createOrganizationWithLicense({
      organization: {
        name: form.name.trim(),
        slug: form.slug.trim() || null,
        address: form.address.trim() || null,
        centerLat: form.centerLat ? Number(form.centerLat) : null,
        centerLng: form.centerLng ? Number(form.centerLng) : null,
      },
      license: {
        plan: form.plan.trim() || 'Institucional',
        startDate: form.startDate,
        endDate: form.endDate,
        maxUsers: Number(form.maxUsers),
        maxZones: Number(form.maxZones),
      },
      admin: {
        fullName: form.adminName.trim(),
        email: form.adminEmail.trim(),
        password: form.adminPassword,
        phone: form.adminPhone.trim() || null,
      },
    })
    organizations.value.push(result.organization)
    licenses.value.unshift(result.license)
    notice.value = `Universidad, licencia y administrador ${result.admin.name} creados correctamente.`
    form.name = ''
    form.slug = ''
    form.address = ''
    form.centerLat = ''
    form.centerLng = ''
    form.adminName = ''
    form.adminEmail = ''
    form.adminPassword = ''
    form.adminPhone = ''
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'No se pudo crear universidad, licencia y administrador.'
  } finally {
    creating.value = false
  }
}

async function toggleStatus(organization: Organization) {
  const action = organization.status === 'activa' ? 'suspender' : 'reactivar'
  if (!window.confirm(`¿Confirmas ${action} ${organization.name}?`)) return
  error.value = null
  notice.value = null
  updatingId.value = organization.id
  try {
    const updated = await updateOrganization(organization.id, {
      status: organization.status === 'activa' ? 'suspendida' : 'activa',
    })
    const index = organizations.value.findIndex((item) => item.id === updated.id)
    if (index >= 0) organizations.value[index] = updated
    notice.value = `Universidad ${updated.name} marcada como ${updated.status}.`
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'No se pudo actualizar la universidad.'
  } finally {
    updatingId.value = null
  }
}

function startEdit(organization: Organization) {
  editingId.value = organization.id
  editingForm.name = organization.name
  editingForm.slug = organization.slug ?? ''
  editingForm.address = organization.address ?? ''
  editingForm.centerLat = organization.centerLat?.toString() ?? ''
  editingForm.centerLng = organization.centerLng?.toString() ?? ''
}

function cancelEdit() {
  editingId.value = null
}

async function saveOrganization() {
  if (!editingId.value) return
  error.value = null
  notice.value = null
  updatingId.value = editingId.value
  try {
    const updated = await updateOrganization(editingId.value, {
      name: editingForm.name.trim(),
      slug: editingForm.slug.trim() || null,
      address: editingForm.address.trim() || null,
      centerLat: editingForm.centerLat ? Number(editingForm.centerLat) : null,
      centerLng: editingForm.centerLng ? Number(editingForm.centerLng) : null,
    })
    const index = organizations.value.findIndex((item) => item.id === updated.id)
    if (index >= 0) organizations.value[index] = updated
    notice.value = `Datos de ${updated.name} actualizados.`
    editingId.value = null
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'No se pudieron guardar los datos.'
  } finally {
    updatingId.value = null
  }
}
</script>

<template>
  <div class="orgs">
    <header class="page-header">
      <div>
        <h1>Universidades</h1>
        <p class="text-muted">Alta, suspensión y administrador inicial de cada institución.</p>
      </div>
      <router-link class="btn btn--ghost" to="/superadmin/licencias">Gestionar licencias</router-link>
    </header>

    <p v-if="notice" class="orgs__ok">{{ notice }}</p>
    <p v-if="error" class="orgs__error">{{ error }}</p>
    <p v-if="loading" class="text-muted">Cargando universidades...</p>

    <section v-if="editingId" class="card orgs__card">
      <h2>Editar universidad</h2>
      <form class="orgs__form" @submit.prevent="saveOrganization">
        <label class="field"><span>Nombre</span><input v-model.trim="editingForm.name" required /></label>
        <label class="field"><span>Slug</span><input v-model.trim="editingForm.slug" /></label>
        <label class="field"><span>Dirección</span><input v-model.trim="editingForm.address" /></label>
        <label class="field"><span>Latitud central</span><input v-model="editingForm.centerLat" type="number" step="any" /></label>
        <label class="field"><span>Longitud central</span><input v-model="editingForm.centerLng" type="number" step="any" /></label>
        <footer class="orgs__wide orgs__edit-actions">
          <button class="btn btn--ghost" type="button" :disabled="updatingId !== null" @click="cancelEdit">Cancelar</button>
          <button class="btn" type="submit" :disabled="updatingId !== null">Guardar cambios</button>
        </footer>
      </form>
    </section>

    <section class="card orgs__card">
      <h2>Nueva universidad, licencia y administrador</h2>
      <form class="orgs__form" @submit.prevent="submitOrganization">
        <fieldset class="orgs__fieldset orgs__wide">
          <legend>Universidad</legend>
          <label class="field">
            <span>Nombre</span>
            <input v-model="form.name" required placeholder="Universidad..." />
          </label>
          <label class="field">
            <span>Slug</span>
            <input v-model="form.slug" placeholder="utp" />
          </label>
          <label class="field">
            <span>Dirección</span>
            <input v-model="form.address" placeholder="Ciudad, estado" />
          </label>
          <label class="field">
            <span>Latitud central</span>
            <input v-model="form.centerLat" type="number" step="any" placeholder="20.5873" />
          </label>
          <label class="field">
            <span>Longitud central</span>
            <input v-model="form.centerLng" type="number" step="any" placeholder="-90.0036" />
          </label>
        </fieldset>
        <fieldset class="orgs__fieldset orgs__wide">
          <legend>Licencia</legend>
          <label class="field">
            <span>Plan</span>
            <input v-model="form.plan" required />
          </label>
          <label class="field">
            <span>Inicio</span>
            <input v-model="form.startDate" type="date" required />
          </label>
          <label class="field">
            <span>Fin</span>
            <input v-model="form.endDate" type="date" required />
          </label>
          <label class="field">
            <span>Cupo de usuarios</span>
            <input v-model.number="form.maxUsers" type="number" min="1" required />
          </label>
          <label class="field">
            <span>Cupo de zonas</span>
            <input v-model.number="form.maxZones" type="number" min="1" required />
          </label>
        </fieldset>
        <fieldset class="orgs__fieldset orgs__wide">
          <legend>Administrador</legend>
          <label class="field">
            <span>Nombre completo</span>
            <input v-model="form.adminName" required />
          </label>
          <label class="field">
            <span>Correo</span>
            <input v-model="form.adminEmail" type="email" required />
          </label>
          <label class="field">
            <span>Contraseña temporal</span>
            <input v-model="form.adminPassword" type="password" minlength="8" autocomplete="new-password" required />
          </label>
          <label class="field">
            <span>Teléfono</span>
            <input v-model="form.adminPhone" type="tel" placeholder="Opcional" />
          </label>
        </fieldset>
        <footer class="orgs__wide">
          <button class="btn" type="submit" :disabled="creating">
            {{ creating ? 'Creando...' : 'Crear universidad, licencia y administrador' }}
          </button>
        </footer>
      </form>
    </section>

    <section class="card orgs__card">
      <h2>Universidades registradas</h2>
      <div class="orgs__table-wrap">
        <table class="orgs__table">
          <thead>
            <tr>
              <th>Universidad</th>
              <th>Centro</th>
              <th>Estado</th>
              <th>Licencia</th>
              <th>Acciones</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="org in organizations" :key="org.id">
              <td>
                <strong>{{ org.name }}</strong>
                <div class="text-muted orgs__small">{{ org.slug ?? 'sin slug' }}</div>
              </td>
              <td class="text-muted">
                {{ org.centerLat != null && org.centerLng != null ? `${org.centerLat}, ${org.centerLng}` : 'Sin centro' }}
              </td>
              <td><span class="badge">{{ org.status }}</span></td>
              <td class="text-muted">{{ licenseByOrg.get(org.id)?.effectiveStatus ?? 'sin licencia' }}</td>
              <td>
                <button class="btn btn--ghost btn--small" type="button" :disabled="updatingId !== null" @click="startEdit(org)">
                  Editar
                </button>
                <button class="btn btn--ghost btn--small" :disabled="updatingId === org.id" @click="toggleStatus(org)">
                  {{ org.status === 'activa' ? 'Suspender' : 'Activar' }}
                </button>
              </td>
            </tr>
            <tr v-if="organizations.length === 0">
              <td colspan="5" class="text-muted">Sin universidades.</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>

<style scoped>
.orgs {
  display: flex;
  flex-direction: column;
  gap: 18px;
  max-width: 1100px;
}

.page-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}

.page-header h1 {
  margin: 0;
  font-size: 24px;
}

.orgs__card {
  padding: 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.orgs__card h2 {
  margin: 0;
  font-size: 15px;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: var(--text-muted);
}

.orgs__form {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.orgs__fieldset {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: 12px;
  min-width: 0;
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: 10px;
}

.orgs__fieldset legend {
  padding: 0 6px;
  color: var(--accent);
  font-size: 12px;
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.orgs__wide {
  grid-column: 1 / -1;
}

.orgs__edit-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.orgs__hint,
.orgs__small {
  font-size: 12px;
  margin: 0;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--text-muted);
}

.field input,
.field select {
  background: var(--input-bg);
  border: 1px solid var(--input-border);
  border-radius: 10px;
  color: var(--text);
  padding: 10px 12px;
  outline: none;
  text-transform: none;
  letter-spacing: normal;
  font-size: 14px;
}

.field input:focus,
.field select:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px rgba(47, 224, 234, 0.16);
}

.orgs__table-wrap {
  overflow-x: auto;
}

.orgs__table {
  width: 100%;
  border-collapse: collapse;
  font-size: 14px;
}

.orgs__table th,
.orgs__table td {
  padding: 10px 12px;
  border-bottom: 1px solid var(--border);
  text-align: left;
  white-space: nowrap;
}

.orgs__table th {
  color: var(--text-muted);
  font-size: 12px;
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.orgs__ok {
  color: var(--success);
}

.orgs__error {
  color: var(--danger);
}

</style>
