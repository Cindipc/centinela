import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  corsJson,
  handleCorsRequest,
  type CorsConfiguration,
} from '../../supabase/functions/_shared/cors.ts'
import { authorizeUserCreationRole } from '../../supabase/functions/_shared/edgeRules.ts'

function deniedStatus(decision: ReturnType<typeof authorizeUserCreationRole>): number | null {
  return decision.allowed ? null : decision.status
}

const corsConfig: CorsConfiguration = {
  allowedOrigin: 'https://centinela.example.edu,http://localhost:5173',
  development: false,
}

test('OPTIONS responde 200 con CORS para los orígenes permitidos', () => {
  const request = new Request('https://project.supabase.co/functions/v1/create-user', {
    method: 'OPTIONS',
    headers: {
      Origin: 'http://localhost:5173',
      'Access-Control-Request-Method': 'POST',
    },
  })

  const response = handleCorsRequest(request, corsConfig)
  assert.ok(response)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'http://localhost:5173')
  assert.equal(
    response.headers.get('Access-Control-Allow-Headers'),
    'authorization, x-client-info, apikey, content-type'
  )
  assert.equal(response.headers.get('Access-Control-Allow-Methods'), 'POST, OPTIONS')
})

test('las respuestas de error incluyen CORS para el origen permitido', async () => {
  const request = new Request('https://project.supabase.co/functions/v1/create-user', {
    method: 'POST',
    headers: { Origin: 'https://centinela.example.edu' },
  })

  const response = corsJson(request, { error: 'No autorizado.' }, 403, corsConfig)
  assert.equal(response.status, 403)
  assert.equal(
    response.headers.get('Access-Control-Allow-Origin'),
    'https://centinela.example.edu'
  )
  assert.equal(response.headers.get('Content-Type'), 'application/json')
  assert.deepEqual(await response.json(), { error: 'No autorizado.' })
})

test('la política de roles se valida en servidor para cada llamada', () => {
  assert.deepEqual(authorizeUserCreationRole('admin', 'admin'), {
    allowed: false,
    status: 403,
    message: 'Solo el superadmin puede crear administradores.',
  })
  assert.equal(authorizeUserCreationRole('admin', 'seguridad').allowed, true)
  assert.equal(authorizeUserCreationRole('admin', 'usuario').allowed, true)
  assert.equal(deniedStatus(authorizeUserCreationRole('usuario', 'ti')), 403)
  assert.equal(deniedStatus(authorizeUserCreationRole('seguridad', 'usuario')), 403)
  assert.equal(authorizeUserCreationRole('superadmin', 'admin').allowed, true)
  assert.equal(deniedStatus(authorizeUserCreationRole('superadmin', 'superadmin')), 403)
  assert.equal(deniedStatus(authorizeUserCreationRole('superadmin', 'otro')), 400)
})
