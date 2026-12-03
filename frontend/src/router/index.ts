import { createRouter, createWebHistory } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { homePathFor } from '@/navigation/roleNav'
import type { Role } from '@backend/types'
import DashboardView from '@/views/DashboardView.vue'
import IncidentsView from '@/views/IncidentsView.vue'
import NewReportView from '@/views/NewReportView.vue'
import EmergencyView from '@/views/EmergencyView.vue'
import InventoryView from '@/views/InventoryView.vue'
import NotificationsView from '@/views/NotificationsView.vue'
import SettingsView from '@/views/SettingsView.vue'
import MapView from '@/views/MapView.vue'
import UsersView from '@/views/admin/UsersView.vue'
import AuditLogsView from '@/views/AuditLogsView.vue'
import SuperadminDashboardView from '@/views/superadmin/SuperadminDashboardView.vue'
import OrganizationsView from '@/views/superadmin/OrganizationsView.vue'
import LicensesView from '@/views/superadmin/LicensesView.vue'
import OrganizationDetailView from '@/views/superadmin/OrganizationDetailView.vue'
import AdministratorsView from '@/views/superadmin/AdministratorsView.vue'
import LoginView from '@/views/LoginView.vue'
import InicioView from '@/views/usuario/InicioView.vue'
import ReportarView from '@/views/usuario/ReportarView.vue'
import MisReportesView from '@/views/usuario/MisReportesView.vue'
import PerfilView from '@/views/usuario/PerfilView.vue'
import ColaSeguridadView from '@/views/seguridad/ColaSeguridadView.vue'
import DetalleIncidenteView from '@/views/seguridad/DetalleIncidenteView.vue'
import MapaSeguridadView from '@/views/seguridad/MapaSeguridadView.vue'
import ColaTicketsView from '@/views/ti/ColaTicketsView.vue'
import DetalleTicketView from '@/views/ti/DetalleTicketView.vue'

const SUPERADMIN: Role[] = ['superadmin']
const ADMIN: Role[] = ['admin']
const ADMIN_TI: Role[] = ['admin', 'ti']
const ADMIN_AUDIT: Role[] = ['superadmin']
const SEGURIDAD: Role[] = ['seguridad']
const TI: Role[] = ['ti']
const USUARIO: Role[] = ['usuario']
const CAMPUS_ROLES: Role[] = ['admin', 'seguridad', 'ti', 'usuario']

const router = createRouter({
  history: createWebHistory(),
  scrollBehavior: () => ({ top: 0 }),
  routes: [
    // ---- Entry point: cada rol aterriza en su propia vista ----
    { path: '/', name: 'home', redirect: () => homePathFor(useAuthStore().user?.role) },

    // ---- Login (única pantalla de acceso para todos los roles) ----
    { path: '/login', name: 'login', component: LoginView, meta: { public: true } },
    {
      path: '/cambiar-contrasena',
      name: 'password-change',
      component: () => import('@/views/PasswordChangeView.vue'),
      meta: { public: true },
    },
    {
      path: '/servicio-suspendido',
      name: 'service-suspended',
      component: () => import('@/views/ServiceSuspendedView.vue'),
      meta: { public: true },
    },

    // ---- Panel global del superadmin ----
    {
      path: '/superadmin',
      name: 'superadmin-dashboard',
      component: SuperadminDashboardView,
      meta: { roles: SUPERADMIN },
    },
    {
      path: '/superadmin/universidades',
      name: 'superadmin-organizations',
      component: OrganizationsView,
      meta: { roles: SUPERADMIN },
    },
    {
      path: '/superadmin/licencias',
      name: 'superadmin-licenses',
      component: LicensesView,
      meta: { roles: SUPERADMIN },
    },
    {
      path: '/superadmin/administradores',
      name: 'superadmin-administrators',
      component: AdministratorsView,
      meta: { roles: SUPERADMIN },
    },
    {
      path: '/superadmin/universidad/:organizationId',
      name: 'superadmin-organization-detail',
      component: OrganizationDetailView,
      meta: { roles: SUPERADMIN },
      props: true,
    },
    {
      path: '/auditoria',
      name: 'audit',
      component: AuditLogsView,
      meta: { roles: ADMIN_AUDIT },
    },

    // ---- Vistas de administración ----
    { path: '/dashboard', name: 'dashboard', component: DashboardView, meta: { roles: ADMIN } },
    { path: '/incidents', name: 'incidents', component: IncidentsView, meta: { roles: ADMIN } },
    { path: '/new-report', name: 'new-report', component: NewReportView, meta: { roles: ADMIN } },
    { path: '/emergency', name: 'emergency', component: EmergencyView, meta: { roles: ADMIN } },
    { path: '/inventory', name: 'inventory', component: InventoryView, meta: { roles: ADMIN } },
    { path: '/estadisticas', name: 'statistics', component: () => import('@/views/StatisticsView.vue'), meta: { roles: ADMIN } },
    { path: '/notifications', name: 'notifications', component: NotificationsView, meta: { roles: ADMIN_TI } },
    { path: '/settings', name: 'settings', component: SettingsView, meta: { roles: ADMIN } },
    { path: '/configuracion/usuarios', name: 'users', component: UsersView, meta: { roles: ADMIN } },

    // ---- Mapa del campus (accesible a todos los roles autenticados;
    //      los datos que se ven los limita RLS, no el frontend) ----
    { path: '/mapa', name: 'mapa', component: MapView, meta: { roles: CAMPUS_ROLES } },

    // ---- Rol usuario ----
    { path: '/inicio', name: 'inicio', component: InicioView, meta: { roles: USUARIO } },
    { path: '/reportar', name: 'reportar', component: ReportarView, meta: { roles: USUARIO } },
    { path: '/mis-reportes', name: 'mis-reportes', component: MisReportesView, meta: { roles: USUARIO } },
    { path: '/perfil', name: 'perfil', component: PerfilView, meta: { roles: USUARIO } },

    // ---- Rol seguridad ----
    { path: '/seguridad/cola', name: 'seguridad-cola', component: ColaSeguridadView, meta: { roles: SEGURIDAD } },
    {
      path: '/seguridad/incidente/:id',
      name: 'seguridad-detalle',
      component: DetalleIncidenteView,
      meta: { roles: SEGURIDAD },
      props: true,
    },
    { path: '/seguridad/mapa', name: 'seguridad-mapa', component: MapaSeguridadView, meta: { roles: SEGURIDAD } },

    // ---- Rol TI ----
    { path: '/ti/tickets', name: 'ti-tickets', component: ColaTicketsView, meta: { roles: TI } },
    { path: '/maintenance', name: 'maintenance', component: () => import('@/views/MaintenanceView.vue'), meta: { roles: ['admin', 'ti'] } },
    {
      path: '/ti/ticket/:id',
      name: 'ti-ticket',
      component: DetalleTicketView,
      meta: { roles: TI },
      props: true,
    },

    { path: '/:pathMatch(.*)*', name: 'not-found', redirect: '/' },
  ],
})

router.beforeEach(async (to) => {
  const auth = useAuthStore()
  await auth.ensureReady()

  const home = homePathFor(auth.user?.role)

  // Sin sesión: todo (menos el login) es inaccesible.
  if (!auth.isAuthenticated) {
    return to.meta.public && to.name !== 'password-change' && to.name !== 'service-suspended'
      ? true
      : to.name === 'password-change' || to.name === 'service-suspended'
        ? { name: 'login' }
        : { name: 'login', query: { redirect: to.fullPath } }
  }

  if (auth.isServiceSuspended) {
    return to.name === 'service-suspended' ? true : { name: 'service-suspended' }
  }

  if (auth.mustChangePassword) {
    return to.name === 'password-change' ? true : { name: 'password-change' }
  }
  if (to.name === 'password-change' || to.name === 'service-suspended') {
    return home
  }

  // Con sesión: el login y la raíz redirigen a la vista del rol.
  if (to.meta.public || to.name === 'home') {
    return home
  }

  // Rutas restringidas por rol (ej. /dashboard o /configuracion/usuarios).
  const allowed = to.meta.roles as Role[] | undefined
  if (allowed && !allowed.includes(auth.user!.role)) {
    return home
  }

  return true
})

export default router