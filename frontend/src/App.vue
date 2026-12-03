<script setup lang="ts">
import { computed, onMounted, onUnmounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from './stores/auth'
import Sidebar from './components/layout/Sidebar.vue'
import Topbar from './components/layout/Topbar.vue'
import MobileNav from './components/layout/MobileNav.vue'
import PanicButton from './components/emergency/PanicButton.vue'

const auth = useAuthStore()
const route = useRoute()
const router = useRouter()

async function logoutFromServiceLock() {
  await auth.signOut()
  await router.replace({ name: 'login' })
}

let refreshTimer: ReturnType<typeof setInterval> | null = null
function refreshSessionContext() {
  if (!auth.isAuthenticated || document.visibilityState !== 'visible') return
  void auth.refreshContext().catch(() => undefined)
}

onMounted(() => {
  window.addEventListener('focus', refreshSessionContext)
  document.addEventListener('visibilitychange', refreshSessionContext)
  refreshTimer = window.setInterval(refreshSessionContext, 10 * 60 * 1000)
})

onUnmounted(() => {
  window.removeEventListener('focus', refreshSessionContext)
  document.removeEventListener('visibilitychange', refreshSessionContext)
  if (refreshTimer) window.clearInterval(refreshTimer)
})

// El layout con navegación solo aparece dentro de la app; el login va a pantalla completa.
const withShell = computed(
  () =>
    auth.isAuthenticated &&
    !auth.isServiceSuspended &&
    !auth.mustChangePassword &&
    route.name !== 'login'
)
</script>

<template>
  <div v-if="auth.isServiceSuspended" class="service-lock">
    <section class="service-lock__card" role="alert">
      <h1>Servicio suspendido</h1>
      <p>Contacta al proveedor para recuperar el acceso a tu universidad.</p>
      <button class="btn" type="button" @click="logoutFromServiceLock">Cerrar sesión</button>
    </section>
  </div>
  <div v-else-if="withShell" class="app-shell" :class="{ 'app-shell--readonly': auth.isLicenseReadOnly }">
    <Sidebar />
    <div class="app-main">
      <Topbar />
      <main class="app-content">
        <div v-if="auth.isLicenseReadOnly" class="license-banner" role="status">
          Licencia {{ auth.license?.status }}: modo de solo lectura. Puedes consultar la información; las operaciones de pánico siguen disponibles.
        </div>
        <div
          v-if="auth.role === 'admin' && auth.licenseDaysRemaining !== null && auth.licenseDaysRemaining >= 0 && auth.licenseDaysRemaining <= 30"
          class="license-notice"
          role="status"
        >
          Tu licencia vence en {{ auth.licenseDaysRemaining }} días.
        </div>
        <p v-if="auth.contextError" class="license-error" role="alert">
          No se pudo actualizar la información de licencia: {{ auth.contextError }}
        </p>
        <router-view />
      </main>
    </div>
    <MobileNav />
    <PanicButton />
  </div>
  <div v-else-if="route.name === 'password-change'" class="app-content app-content--full">
    <router-view />
  </div>
  <div v-else class="app-shell">
    <main class="app-content app-content--full">
      <router-view />
    </main>
  </div>
</template>

<style scoped>
.license-banner,
.license-notice,
.license-error {
  margin: 0 0 16px;
  padding: 12px 16px;
  border-radius: 10px;
}

.license-banner {
  position: sticky;
  top: 0;
  z-index: 20;
  background: var(--warning-soft);
  border: 1px solid var(--warning);
  color: var(--text);
}

.license-notice {
  background: var(--panel);
  border: 1px solid var(--border);
  color: var(--text-muted);
}

.license-error {
  background: var(--danger-soft);
  color: var(--danger);
}

.service-lock {
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: 24px;
  background: var(--shell-bg);
}

.service-lock__card {
  max-width: 440px;
  padding: 28px;
  border: 1px solid var(--border);
  border-radius: 16px;
  background: var(--panel);
  text-align: center;
}

.service-lock__card h1 {
  margin-top: 0;
}

@media (prefers-reduced-motion: reduce) {
  .app-shell--readonly *,
  .service-lock * {
    scroll-behavior: auto !important;
    animation-duration: 0.01ms !important;
    transition-duration: 0.01ms !important;
  }
}
</style>