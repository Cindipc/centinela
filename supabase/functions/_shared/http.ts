import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.116.0'
import {
  addCorsHeaders,
  corsJson,
  handleCorsRequest,
  type CorsConfiguration,
} from './cors.ts'

export type Caller = {
  id: string
  role: string
  organizationId: string | null
}

type Authorization =
  | {
      ok: true
      caller: Caller
      admin: SupabaseClient
    }
  | {
      ok: false
      response: Response
    }

function corsConfiguration(): CorsConfiguration {
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
  let development = false
  try {
    const hostname = new URL(supabaseUrl).hostname
    development = ['localhost', '127.0.0.1', '::1', 'kong'].includes(hostname)
  } catch {
    development = false
  }
  return {
    allowedOrigin: Deno.env.get('ALLOWED_ORIGIN') || undefined,
    legacyOrigins: Deno.env.get('CORS_ORIGINS') || undefined,
    development,
  }
}

function supabaseConfigurationError(): string | null {
  if (!Deno.env.get('SUPABASE_URL')) return 'Falta la variable SUPABASE_URL.'
  if (!Deno.env.get('SUPABASE_ANON_KEY')) return 'Falta la variable SUPABASE_ANON_KEY.'
  if (
    !Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') &&
    !Deno.env.get('SUPABASE_SECRET_KEY')
  ) {
    return 'Falta la clave de servicio de Supabase.'
  }
  return null
}

export function json(req: Request, body: unknown, status = 200): Response {
  return corsJson(req, body, status, corsConfiguration())
}

export function logUnexpectedError(functionName: string, cause: unknown): void {
  const message = cause instanceof Error ? cause.message : 'Error desconocido'
  const sanitized = message
    .replace(/Bearer\s+\S+/gi, 'Bearer [redactado]')
    .replace(/(password|access_token|refresh_token|apikey|service_role)\s*[:=]\s*[^,\s]+/gi, '$1=[redactado]')
  console.error(`[${functionName}] Error inesperado: ${sanitized}`)
}

export function serve(
  functionName: string,
  handler: (req: Request) => Promise<Response>
): void {
  Deno.serve(async (req) => {
    const config = corsConfiguration()
    const corsResponse = handleCorsRequest(req, config)
    if (corsResponse) return corsResponse

    const configurationError = supabaseConfigurationError()
    if (configurationError) {
      console.error(`[${functionName}] ${configurationError}`)
      return corsJson(req, { error: 'La función no está configurada correctamente.' }, 500, config)
    }

    try {
      return addCorsHeaders(req, await handler(req), config)
    } catch (cause) {
      logUnexpectedError(functionName, cause)
      return corsJson(
        req,
        { error: 'Ocurrió un error inesperado. Intenta de nuevo.' },
        500,
        config
      )
    }
  })
}

export function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

export async function authorize(req: Request): Promise<Authorization> {
  const url = Deno.env.get('SUPABASE_URL') ?? ''
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
  const secretKey =
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ??
    Deno.env.get('SUPABASE_SECRET_KEY') ??
    ''

  if (!url || !anonKey || !secretKey) {
    return {
      ok: false,
      response: json(req, { error: 'La función no está configurada correctamente.' }, 500),
    }
  }

  const bearer = req.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/i)
  const accessToken = bearer?.[1].trim() ?? ''
  if (!accessToken) {
    return {
      ok: false,
      response: json(req, { error: 'Inicia sesión para continuar.' }, 401),
    }
  }

  const callerClient = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { persistSession: false },
  })
  const { data, error } = await callerClient.auth.getUser(accessToken)
  if (error || !data.user) {
    return {
      ok: false,
      response: json(req, { error: 'La sesión es inválida o ha vencido.' }, 401),
    }
  }

  const admin = createClient(url, secretKey, { auth: { persistSession: false } })
  const { data: profile, error: profileError } = await admin
    .from('profiles')
    .select('role, organization_id')
    .eq('id', data.user.id)
    .maybeSingle()

  if (profileError) {
    return {
      ok: false,
      response: json(req, { error: `No se pudo verificar el perfil: ${profileError.message}` }, 500),
    }
  }
  if (!profile) {
    return {
      ok: false,
      response: json(req, { error: 'No se encontró el perfil del usuario.' }, 403),
    }
  }

  return {
    ok: true,
    caller: {
      id: data.user.id,
      role: profile.role,
      organizationId: profile.organization_id,
    },
    admin,
  }
}

export async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await req.json()
    return body !== null && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

export async function licenseUsage(
  req: Request,
  admin: SupabaseClient,
  organizationId: string
): Promise<
  | { ok: true; usage: Record<string, unknown> }
  | { ok: false; response: Response }
> {
  const { data, error } = await admin.rpc('license_usage', { p_org: organizationId })
  if (error) {
    return {
      ok: false,
      response: json(req, { error: `No se pudo validar la licencia: ${error.message}` }, 500),
    }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return {
      ok: false,
      response: json(req, { error: 'La universidad no tiene una licencia válida.' }, 409),
    }
  }
  return { ok: true, usage: data as Record<string, unknown> }
}

export function inactiveLicenseMessage(status: unknown): string {
  if (status === 'vencida') return 'La licencia está vencida.'
  if (status === 'suspendida') return 'La licencia está suspendida.'
  if (status === 'pendiente') return 'La licencia aún no está vigente.'
  if (status === 'sin_licencia') return 'La universidad no tiene una licencia.'
  return 'La licencia de la universidad no está activa.'
}
