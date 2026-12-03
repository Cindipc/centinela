export type CreatableUserRole = 'admin' | 'seguridad' | 'ti' | 'usuario'
const CREATABLE_ROLES = new Set<string>(['admin', 'seguridad', 'ti', 'usuario'])

function isCreatableRole(value: unknown): value is CreatableUserRole {
  return typeof value === 'string' && CREATABLE_ROLES.has(value)
}

export type UserCreationRoleDecision =
  | { allowed: true; role: CreatableUserRole }
  | { allowed: false; status: 400 | 403; message: string }

export function authorizeUserCreationRole(
  callerRole: string,
  requestedRole: unknown
): UserCreationRoleDecision {
  if (callerRole !== 'admin' && callerRole !== 'superadmin') {
    return { allowed: false, status: 403, message: 'No tienes permiso para crear usuarios.' }
  }
  if (requestedRole === 'superadmin') {
    return { allowed: false, status: 403, message: 'El rol superadmin solo se asigna manualmente.' }
  }
  if (!isCreatableRole(requestedRole)) {
    return { allowed: false, status: 400, message: 'Rol no válido.' }
  }
  if (callerRole === 'admin' && requestedRole === 'admin') {
    return { allowed: false, status: 403, message: 'Solo el superadmin puede crear administradores.' }
  }
  return { allowed: true, role: requestedRole }
}
