export interface CorsConfiguration {
  allowedOrigin?: string
  legacyOrigins?: string
  development: boolean
}

function configuredOrigins(config: CorsConfiguration): Set<string> {
  return new Set(
    (config.allowedOrigin ?? config.legacyOrigins ?? '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean)
  )
}

export function isOriginAllowed(
  origin: string | null,
  config: CorsConfiguration
): boolean {
  if (!origin) return true
  const origins = configuredOrigins(config)
  return origins.size > 0
    ? origins.has(origin)
    : config.allowedOrigin === undefined &&
        config.legacyOrigins === undefined &&
        config.development
}

export function corsHeaders(
  origin: string | null,
  config: CorsConfiguration
): Headers {
  const headers = new Headers({
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  })
  if (!origin) return headers

  const origins = configuredOrigins(config)
  if (origins.has(origin)) {
    headers.set('Access-Control-Allow-Origin', origin)
  } else if (
    config.allowedOrigin === undefined &&
    config.legacyOrigins === undefined &&
    config.development
  ) {
    headers.set('Access-Control-Allow-Origin', '*')
  }
  return headers
}

export function corsJson(
  request: Request,
  body: unknown,
  status: number,
  config: CorsConfiguration
): Response {
  const headers = corsHeaders(request.headers.get('Origin'), config)
  headers.set('Content-Type', 'application/json')
  return new Response(JSON.stringify(body), { status, headers })
}

export function handleCorsRequest(
  request: Request,
  config: CorsConfiguration
): Response | null {
  const origin = request.headers.get('Origin')
  if (!isOriginAllowed(origin, config)) {
    return corsJson(request, { error: 'Origen no autorizado.' }, 403, config)
  }
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 200,
      headers: corsHeaders(origin, config),
    })
  }
  return null
}

export function addCorsHeaders(
  request: Request,
  response: Response,
  config: CorsConfiguration
): Response {
  const headers = new Headers(response.headers)
  corsHeaders(request.headers.get('Origin'), config).forEach((value, key) => {
    headers.set(key, value)
  })
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}
