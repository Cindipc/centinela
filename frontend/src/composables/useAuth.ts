import { storeToRefs } from 'pinia'
import { useAuthStore } from '@/stores/auth'

export function useAuth() {
  const auth = useAuthStore()
  const {
    user,
    context,
    loading,
    error,
    contextError,
    isAuthenticated,
    role,
    homePath,
    organizationCenter,
    license,
    mustChangePassword,
    isLicenseReadOnly,
    isServiceSuspended,
    licenseDaysRemaining,
  } = storeToRefs(auth)
  return {
    user,
    context,
    loading,
    error,
    contextError,
    isAuthenticated,
    role,
    homePath,
    organizationCenter,
    license,
    mustChangePassword,
    isLicenseReadOnly,
    isServiceSuspended,
    licenseDaysRemaining,
    refreshContext: auth.refreshContext,
    updatePassword: auth.updatePassword,
    signIn: auth.signIn,
    signOut: auth.signOut,
    restoreSession: auth.restoreSession,
  }
}