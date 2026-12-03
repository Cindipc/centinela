import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { login, logout, getSession, changeOwnPassword } from '@backend/api/authApi'
import { getMyContext } from '@backend/api/organizationsApi'
import { homePathFor } from '@/navigation/roleNav'
import type { MyContext, Profile, Role } from '@backend/types'

export const useAuthStore = defineStore('auth', () => {
  const user = ref<Profile | null>(null)
  const context = ref<MyContext | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)
  const contextError = ref<string | null>(null)
  /** true cuando ya se intentó recuperar la sesión (evita correr el guard sin datos). */
  const ready = ref(false)
  let restorePromise: Promise<void> | null = null

  const isAuthenticated = computed(() => user.value !== null)
  const role = computed<Role | null>(() => context.value?.role ?? user.value?.role ?? null)
  const homePath = computed(() => homePathFor(role.value))
  const organizationCenter = computed(() => context.value?.organizationCenter ?? null)
  const license = computed(() => context.value?.license ?? null)
  const mustChangePassword = computed(() => user.value?.mustChangePassword === true)
  const isLicenseReadOnly = computed(
    () =>
      role.value !== 'superadmin' &&
      (license.value?.status === 'vencida' || license.value?.status === 'pendiente')
  )
  const isServiceSuspended = computed(
    () =>
      user.value !== null &&
      context.value !== null &&
      role.value !== 'superadmin' &&
      (!license.value ||
        context.value?.organizationStatus === 'suspendida' ||
        license.value?.status === 'suspendida' ||
        license.value?.status === 'sin_licencia')
  )
  const licenseDaysRemaining = computed(() => {
    const endDate = license.value?.endDate
    if (!endDate) return null
    const end = new Date(`${endDate}T00:00:00Z`).getTime()
    if (!Number.isFinite(end)) return null
    return Math.ceil((end - Date.now()) / 86_400_000)
  })

  async function refreshContext(): Promise<void> {
    contextError.value = null
    try {
      const nextContext = await getMyContext()
      if (!nextContext) throw new Error('No se pudo obtener el contexto de la cuenta.')
      context.value = nextContext
      if (user.value) {
        user.value = {
          ...user.value,
          role: nextContext.role,
          organizationId: nextContext.organizationId,
          organizationName: nextContext.organizationName,
        }
      }
    } catch (cause) {
      contextError.value = cause instanceof Error ? cause.message : 'No se pudo actualizar el contexto.'
      throw cause
    }
  }

  async function updatePassword(password: string): Promise<void> {
    await changeOwnPassword(password)
    if (user.value) user.value = { ...user.value, mustChangePassword: false }
  }

  async function signIn(email: string, password: string) {
    loading.value = true
    error.value = null
    try {
      user.value = await login(email, password)
      await refreshContext()
      return user.value
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Error al iniciar sesión'
      user.value = null
      context.value = null
      contextError.value = error.value
      try {
        await logout()
      } catch (logoutError) {
        const detail = logoutError instanceof Error ? logoutError.message : 'Error desconocido'
        throw new Error(`${error.value} No se pudo cerrar la sesión iniciada: ${detail}`)
      }
      throw e
    } finally {
      loading.value = false
    }
  }

  async function signOut() {
    try {
      await logout()
    } finally {
      user.value = null
      context.value = null
      contextError.value = null
      const [
        { useIncidentsStore },
        { useEmergencyStore },
        { useNotificationsStore },
        { useMapStore },
      ] = await Promise.all([
        import('./incidents'),
        import('./emergency'),
        import('./notifications'),
        import('./map.store'),
      ])
      useIncidentsStore().clearSession()
      useEmergencyStore().clearSession()
      useNotificationsStore().clearSession()
      useMapStore().reset()
    }
  }

  async function restoreSession() {
    const session = await getSession()
    if (session) {
      user.value = session
      await refreshContext()
    } else {
      context.value = null
    }
  }

  /** El router guard espera esto antes de evaluar sesión y rol. */
  function ensureReady(): Promise<void> {
    if (ready.value) return Promise.resolve()
    if (!restorePromise) {
      restorePromise = restoreSession()
        .catch((cause) => {
          contextError.value = cause instanceof Error ? cause.message : 'No se pudo restaurar la sesión.'
          user.value = null
          context.value = null
        })
        .finally(() => {
          ready.value = true
        })
    }
    return restorePromise
  }

  return {
    user,
    context,
    loading,
    error,
    contextError,
    ready,
    isAuthenticated,
    role,
    homePath,
    organizationCenter,
    license,
    mustChangePassword,
    isLicenseReadOnly,
    isServiceSuspended,
    licenseDaysRemaining,
    refreshContext,
    updatePassword,
    signIn,
    signOut,
    restoreSession,
    ensureReady,
  }
})