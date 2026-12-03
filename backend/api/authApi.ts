import { getSupabase } from '../supabase/client'
import { PROFILE_SELECT, mapProfile } from './mappers'
import type { Profile, DbProfileRow } from '../types'

async function profileFor(
  uid: string,
  email: string,
  mustChangePassword = false
): Promise<Profile> {
  const supabase = getSupabase()
  const { data, error } = await supabase.from('profiles').select(PROFILE_SELECT).eq('id', uid).maybeSingle()
  if (error) throw error
  if (!data) throw new Error('Perfil no encontrado en la base de datos.')
  return { ...mapProfile(data as unknown as DbProfileRow, email), mustChangePassword }
}

export async function login(email: string, password: string): Promise<Profile> {
  const supabase = getSupabase()
  const { data, error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) throw error
  if (!data.session) throw new Error('No se pudo iniciar sesión.')
  return profileFor(
    data.session.user.id,
    data.session.user.email ?? email,
    data.session.user.user_metadata?.must_change_password === true
  )
}

export async function logout(): Promise<void> {
  const supabase = getSupabase()
  const { error } = await supabase.auth.signOut()
  if (error) throw error
}

export async function getSession(): Promise<Profile | null> {
  const supabase = getSupabase()
  const { data, error } = await supabase.auth.getSession()
  if (error) throw error
  const session = data.session
  if (!session) return null
  return profileFor(
    session.user.id,
    session.user.email ?? '',
    session.user.user_metadata?.must_change_password === true
  )
}

export async function getProfile(userId: string): Promise<Profile | null> {
  const supabase = getSupabase()
  const { data, error } = await supabase.auth.getUser()
  if (error) throw error
  if (!data.user) return null
  return profileFor(userId, data.user.email ?? '')
}

export async function changeOwnPassword(password: string): Promise<void> {
  const supabase = getSupabase()
  const { data: current, error: currentError } = await supabase.auth.getUser()
  if (currentError) throw currentError
  if (!current.user) throw new Error('Tu sesión expiró. Vuelve a iniciar sesión.')

  const { error } = await supabase.auth.updateUser({
    password,
    data: { ...current.user.user_metadata, must_change_password: false },
  })
  if (error) throw error
}
