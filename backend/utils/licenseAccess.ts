import { getMyContext } from '../api/organizationsApi'

export async function assertLicenseWritable(): Promise<void> {
  const context = await getMyContext()
  if (!context) throw new Error('No se pudo verificar el contexto de la cuenta.')
  if (context.role === 'superadmin') return

  if (context.organizationStatus === 'suspendida') {
    throw new Error('La universidad está suspendida. No se permiten cambios.')
  }
  const status = context.license?.status ?? 'sin_licencia'
  if (status === 'vencida') throw new Error('La licencia está vencida. La universidad está en modo de solo lectura.')
  if (status === 'pendiente') throw new Error('La licencia aún no está vigente. La universidad está en modo de solo lectura.')
  if (status === 'suspendida' || status === 'sin_licencia') {
    throw new Error('El servicio está suspendido. Contacta al proveedor.')
  }
}
