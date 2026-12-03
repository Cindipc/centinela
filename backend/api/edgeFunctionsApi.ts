import {
  FunctionsFetchError,
  FunctionsHttpError,
  FunctionsRelayError,
} from '@supabase/supabase-js'
import { getSupabase, getSupabaseUrl } from '../supabase/client'

interface FunctionErrorBody {
  error?: unknown
  message?: unknown
}

function messageFromPayload(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null
  const body = payload as FunctionErrorBody
  if (typeof body.error === 'string') return body.error
  if (typeof body.message === 'string') return body.message
  return null
}

async function messageFromResponse(response: Response): Promise<string | null> {
  try {
    return messageFromPayload(await response.json())
  } catch {
    return null
  }
}

export async function invokeEdgeFunction<T>(
  functionName: string,
  body: object
): Promise<T> {
  const supabase = getSupabase()
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) {
    throw new Error(`No se pudo validar la sesión: ${sessionError.message}`)
  }

  let session = sessionData.session
  if (!session) throw new Error('Tu sesión expiró. Inicia sesión nuevamente.')
  if (session.expires_at && session.expires_at <= Math.floor(Date.now() / 1000) + 60) {
    const refreshed = await supabase.auth.refreshSession()
    if (refreshed.error || !refreshed.data.session) {
      throw new Error('Tu sesión expiró. Inicia sesión nuevamente.')
    }
    session = refreshed.data.session
  }

  const { data, error } = await supabase.functions.invoke<T>(functionName, { body })
  if (error instanceof FunctionsFetchError) {
    console.error(
      `[Edge Function ${functionName}] No se pudo contactar: ${getSupabaseUrl()}/functions/v1/${functionName}`
    )
    throw new Error('No se pudo contactar al servicio. Revisa tu conexión o que la función esté desplegada.')
  }
  if (error instanceof FunctionsHttpError) {
    const message = await messageFromResponse(error.context)
    if (error.context.status === 401) {
      throw new Error(message ?? 'Tu sesión expiró. Inicia sesión nuevamente.')
    }
    throw new Error(message ?? 'La función rechazó la solicitud.')
  }
  if (error instanceof FunctionsRelayError) {
    throw new Error('El servicio de funciones no respondió correctamente. Intenta de nuevo.')
  }
  if (error) throw new Error('No se pudo completar la solicitud. Intenta de nuevo.')
  return data as T
}
