import { getSupabase } from '../supabase/client'
import type { IncidentEvidence } from '../types'

const BUCKET = 'incident-evidence'
const MAX_BYTES = 5 * 1024 * 1024
const EVIDENCE_SELECT = `
  id, incident_id, storage_path, file_name, mime_type, size_bytes, caption, created_at
`

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

interface DbEvidenceRow {
  id: string
  incident_id: string
  storage_path: string
  file_name: string
  mime_type: string
  size_bytes: number
  caption: string | null
  created_at: string
}

function mapEvidence(row: DbEvidenceRow, url?: string): IncidentEvidence {
  return {
    id: row.id,
    incidentId: row.incident_id,
    storagePath: row.storage_path,
    fileName: row.file_name,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    caption: row.caption ?? null,
    createdAt: row.created_at,
    ...(url ? { url } : {}),
  }
}

export async function uploadEvidence(
  incidentId: string,
  file: File,
  caption?: string | null
): Promise<IncidentEvidence> {
  const extension = EXTENSIONS[file.type]
  if (!extension) {
    throw new Error('Formato de imagen no permitido. Usa JPEG, PNG o WebP.')
  }
  if (file.size > MAX_BYTES) {
    throw new Error('La imagen supera el límite de 5 MB.')
  }

  const supabase = getSupabase()
  const storagePath = `${incidentId}/${crypto.randomUUID()}.${extension}`
  const { error: uploadError } = await supabase.storage.from(BUCKET).upload(storagePath, file, {
    contentType: file.type,
    cacheControl: '3600',
    upsert: false,
  })
  if (uploadError) {
    throw new Error(`No se pudo subir la imagen: ${uploadError.message}`)
  }

  const { data, error } = await supabase
    .from('incident_evidence')
    .insert({
      incident_id: incidentId,
      storage_path: storagePath,
      file_name: file.name.split(/[\\/]/).pop()?.slice(0, 255) || 'evidencia',
      mime_type: file.type,
      size_bytes: file.size,
      caption: caption?.trim() || null,
    })
    .select(EVIDENCE_SELECT)
    .single()
  if (error) {
    const { error: cleanupError } = await supabase.storage.from(BUCKET).remove([storagePath])
    if (error.code === '23514' || /foto|photo|evidence|m[aá]ximo|l[ií]mite|limit/i.test(error.message)) {
      if (cleanupError) {
        throw new Error(`Máximo 5 fotos por incidencia. No se pudo limpiar el archivo temporal: ${cleanupError.message}`)
      }
      throw new Error('Máximo 5 fotos por incidencia.')
    }
    throw new Error(
      cleanupError
        ? `No se pudo guardar la evidencia: ${error.message}. No se pudo limpiar el archivo temporal: ${cleanupError.message}`
        : `No se pudo guardar la evidencia: ${error.message}`
    )
  }
  return mapEvidence(data as unknown as DbEvidenceRow)
}

export async function uploadEvidenceFiles(
  incidentId: string,
  files: File[]
): Promise<{ uploaded: IncidentEvidence[]; errors: string[] }> {
  const uploaded: IncidentEvidence[] = []
  const errors: string[] = []
  for (const file of files) {
    try {
      uploaded.push(await uploadEvidence(incidentId, file))
    } catch (cause) {
      errors.push(
        `${file.name}: ${cause instanceof Error ? cause.message : 'no se pudo subir.'}`
      )
    }
  }
  return { uploaded, errors }
}

export async function listEvidence(incidentId: string): Promise<IncidentEvidence[]> {
  const supabase = getSupabase()
  const { data, error } = await supabase
    .from('incident_evidence')
    .select(EVIDENCE_SELECT)
    .eq('incident_id', incidentId)
    .order('created_at', { ascending: true })
  if (error) throw new Error(`No se pudo listar la evidencia: ${error.message}`)
  const rows = (data ?? []) as unknown as DbEvidenceRow[]
  if (rows.length === 0) return []

  const { data: signed, error: signedError } = await supabase.storage
    .from(BUCKET)
    .createSignedUrls(rows.map((row) => row.storage_path), 3600)
  if (signedError) throw new Error(`No se pudieron abrir las imágenes: ${signedError.message}`)

  const unavailable = (signed ?? []).find((item) => !item.signedUrl)
  if (unavailable) {
    throw new Error(`No se pudo crear un enlace seguro para una evidencia: ${unavailable.path}`)
  }
  const urls = new Map((signed ?? []).map((item) => [item.path, item.signedUrl]))
  return rows.map((row) => mapEvidence(row, urls.get(row.storage_path) ?? undefined))
}
