<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import {
  createAdministrator,
  deleteUser,
  getAdmins,
  getOrganizations,
  resetUserPassword,
  type AdministratorSummary,
} from '@backend/api/superadminApi'
import type { Organization } from '@backend/types'

const administrators = ref<AdministratorSummary[]>([])
const organizations = ref<Organization[]>([])
const loading = ref(true)
const saving = ref(false)
const resetId = ref<string | null>(null)
const error = ref<string | null>(null)
const notice = ref<string | null>(null)

const form = reactive({
  organizationId: '',
  fullName: '',
  email: '',
  password: '',
  phone: '',
})
const resetPassword = ref('')

onMounted(load)

async function load() {
  loading.value = true
  error.value = null
  try {
    const [adminList, orgList] = await Promise.all([getAdmins(), getOrganizations()])
    administrators.value = adminList
    organizations.value = orgList
    if (!form.organizationId && orgList.length) form.organizationId = orgList[0].id
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'No se pudieron cargar los administradores.'
  } finally {
    loading.value = false
  }
}

async function create() {
  error.value = null
  notice.value = null
  if (!form.organizationId || !form.fullName.trim() || !form.email.trim()) {
    error.value = 'Completa universidad, nombre y correo.'
    return
  }
  if (form.password.length < 8) {
    error.value = 'La contraseña temporal debe tener al menos 8 caracteres.'
    return
  }
  saving.value = true
  try {
    await createAdministrator({
      fullName: form.fullName.trim(),
      email: form.email.trim(),
      password: form.password,
      role: 'admin',
      organizationId: form.organizationId,
      phone: form.phone.trim() || null,
    })
    notice.value = 'Administrador creado. Deberá cambiar la contraseña al iniciar sesión.'
    form.fullName = ''
    form.email = ''
    form.password = ''
    form.phone = ''
    administrators.value = await getAdmins()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'No se pudo crear el administrador.'
  } finally {
    saving.value = false
  }
}

async function reset(admin: AdministratorSummary) {
  error.value = null
  notice.value = null
  if (resetPassword.value.length < 8) {
    error.value = 'La contraseña temporal debe tener al menos 8 caracteres.'
    return
  }
  saving.value = true
  try {
    await resetUserPassword(admin.id, resetPassword.value)
    notice.value = `Contraseña restablecida para ${admin.name}; deberá cambiarla al iniciar sesión.`
    resetId.value = null
    resetPassword.value = ''
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'No se pudo restablecer la contraseña.'
  } finally {
    saving.value = false
  }
}

async function deactivate(admin: AdministratorSummary) {
  if (!window.confirm(`¿Desactivar la cuenta de ${admin.name}? No podrá iniciar sesión.`)) return
  error.value = null
  notice.value = null
  saving.value = true
  try {
    await deleteUser(admin.id)
    administrators.value = administrators.value.filter((item) => item.id !== admin.id)
    notice.value = `Cuenta de ${admin.name} desactivada.`
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'No se pudo desactivar el administrador.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="admins">
    <header class="page-header">
      <div>
        <h1>Administradores</h1>
        <p class="text-muted">Cada universidad tiene un administrador. Solo el superadmin puede gestionarlo.</p>
      </div>
    </header>

    <p v-if="notice" class="admins__notice" role="status">{{ notice }}</p>
    <p v-if="error" class="admins__error" role="alert">{{ error }}</p>

    <section class="card admins__card">
      <h2>Crear administrador</h2>
      <form class="admins__form" @submit.prevent="create">
        <label class="field">
          <span>Universidad</span>
          <select v-model="form.organizationId" required>
            <option value="" disabled>Selecciona una universidad</option>
            <option v-for="org in organizations" :key="org.id" :value="org.id">{{ org.name }}</option>
          </select>
        </label>
        <label class="field">
          <span>Nombre completo</span>
          <input v-model.trim="form.fullName" required />
        </label>
        <label class="field">
          <span>Correo</span>
          <input v-model.trim="form.email" type="email" required />
        </label>
        <label class="field">
          <span>Contraseña temporal</span>
          <input v-model="form.password" type="password" minlength="8" autocomplete="new-password" required />
        </label>
        <label class="field">
          <span>Teléfono</span>
          <input v-model.trim="form.phone" type="tel" />
        </label>
        <button class="btn" type="submit" :disabled="saving">Crear administrador</button>
      </form>
    </section>

    <section class="card admins__card">
      <h2>Administradores registrados</h2>
      <p v-if="loading" class="text-muted">Cargando...</p>
      <div v-else class="admins__table-wrap">
        <table>
          <thead><tr><th>Nombre</th><th>Correo</th><th>Universidad</th><th>Estado</th><th>Acciones</th></tr></thead>
          <tbody>
            <template v-for="admin in administrators" :key="admin.id">
              <tr>
                <td>{{ admin.name }}</td>
                <td>{{ admin.email }}</td>
                <td>{{ admin.organizationName ?? 'Sin universidad' }}</td>
                <td>{{ admin.organizationStatus ?? '—' }}</td>
                <td class="admins__actions">
                  <button class="btn btn--ghost btn--small" type="button" :disabled="saving" @click="resetId = resetId === admin.id ? null : admin.id">
                    Restablecer contraseña
                  </button>
                  <button class="btn btn--ghost btn--small" type="button" :disabled="saving" @click="deactivate(admin)">
                    Desactivar
                  </button>
                </td>
              </tr>
              <tr v-if="resetId === admin.id">
                <td colspan="5">
                  <form class="admins__reset" @submit.prevent="reset(admin)">
                    <label class="field">
                      <span>Nueva contraseña temporal</span>
                      <input v-model="resetPassword" type="password" minlength="8" autocomplete="new-password" required />
                    </label>
                    <button class="btn btn--small" type="submit" :disabled="saving">Restablecer</button>
                  </form>
                </td>
              </tr>
            </template>
            <tr v-if="administrators.length === 0"><td colspan="5">No hay administradores registrados.</td></tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>

<style scoped>
.admins {
  display: grid;
  gap: 16px;
}

.page-header h1 {
  margin: 0;
  font-size: 24px;
}

.admins__card {
  display: grid;
  gap: 14px;
  padding: 18px;
}

.admins__card h2 {
  margin: 0;
  font-size: 16px;
}

.admins__form {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  align-items: end;
  gap: 12px;
}

.field {
  display: grid;
  gap: 6px;
  color: var(--text-muted);
  font-size: 12px;
}

.field input,
.field select {
  min-width: 0;
  padding: 9px 10px;
  border: 1px solid var(--input-border);
  border-radius: 8px;
  background: var(--input-bg);
  color: var(--text);
}

.admins__table-wrap {
  overflow: auto;
}

.admins table {
  width: 100%;
  border-collapse: collapse;
}

.admins th,
.admins td {
  padding: 10px;
  border-bottom: 1px solid var(--border);
  text-align: left;
}

.admins__actions,
.admins__reset {
  display: flex;
  align-items: end;
  flex-wrap: wrap;
  gap: 8px;
}

.admins__reset {
  max-width: 480px;
  padding: 8px;
}

.admins__notice { color: var(--success); }
.admins__error { color: var(--danger); }

</style>
