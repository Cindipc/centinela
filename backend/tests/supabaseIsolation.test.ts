import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const env = process.env
const required = [
  'SUPABASE_TEST_URL',
  'SUPABASE_TEST_ANON_KEY',
  'SUPABASE_TEST_SERVICE_ROLE_KEY',
  'SUPABASE_TEST_ORG_A',
  'SUPABASE_TEST_ORG_B',
  'SUPABASE_TEST_SUPERADMIN_EMAIL',
  'SUPABASE_TEST_SUPERADMIN_PASSWORD',
  'SUPABASE_TEST_ADMIN_A_EMAIL',
  'SUPABASE_TEST_ADMIN_A_PASSWORD',
  'SUPABASE_TEST_ADMIN_B_EMAIL',
  'SUPABASE_TEST_ADMIN_B_PASSWORD',
  'SUPABASE_TEST_USER_A_EMAIL',
  'SUPABASE_TEST_USER_A_PASSWORD',
  'SUPABASE_TEST_USER_B_EMAIL',
  'SUPABASE_TEST_USER_B_PASSWORD',
] as const
const missing = required.filter((name) => !env[name])

async function signIn(email: string, password: string): Promise<SupabaseClient> {
  const client = createClient(env.SUPABASE_TEST_URL!, env.SUPABASE_TEST_ANON_KEY!, {
    auth: { persistSession: false },
  })
  const { error } = await client.auth.signInWithPassword({ email, password })
  if (error) throw error
  return client
}

test('Supabase: aislamiento por universidad, licencias y auditoría', {
  skip: missing.length > 0
    ? `Configura las variables de entorno de pruebas: ${missing.join(', ')}`
    : false,
}, async (t) => {
  const service = createClient(env.SUPABASE_TEST_URL!, env.SUPABASE_TEST_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  })
  const [superadmin, adminA, adminB, userA, userB] = await Promise.all([
    signIn(env.SUPABASE_TEST_SUPERADMIN_EMAIL!, env.SUPABASE_TEST_SUPERADMIN_PASSWORD!),
    signIn(env.SUPABASE_TEST_ADMIN_A_EMAIL!, env.SUPABASE_TEST_ADMIN_A_PASSWORD!),
    signIn(env.SUPABASE_TEST_ADMIN_B_EMAIL!, env.SUPABASE_TEST_ADMIN_B_PASSWORD!),
    signIn(env.SUPABASE_TEST_USER_A_EMAIL!, env.SUPABASE_TEST_USER_A_PASSWORD!),
    signIn(env.SUPABASE_TEST_USER_B_EMAIL!, env.SUPABASE_TEST_USER_B_PASSWORD!),
  ])
  const [superAuth, adminAAuth, adminBAuth, normalAAuth, normalBAuth] = await Promise.all([
    superadmin.auth.getUser(),
    adminA.auth.getUser(),
    adminB.auth.getUser(),
    userA.auth.getUser(),
    userB.auth.getUser(),
  ])
  assert.ok(superAuth.data.user)
  assert.ok(adminAAuth.data.user)
  assert.ok(adminBAuth.data.user)
  assert.ok(normalAAuth.data.user)
  assert.ok(normalBAuth.data.user)

  const orgA = env.SUPABASE_TEST_ORG_A!
  const orgB = env.SUPABASE_TEST_ORG_B!
  const marker = `isolation-${randomUUID()}`
  const testAuthIds: string[] = []
  const testOrganizationIds: string[] = []
  const incidentIds: string[] = []
  const panicIds: string[] = []
  const zoneIds: string[] = []

  t.after(async () => {
    for (const id of incidentIds) await service.from('incidents').delete().eq('id', id)
    for (const id of panicIds) await service.from('panic_alerts').delete().eq('id', id)
    for (const id of zoneIds) await service.from('zones').delete().eq('id', id)
    for (const id of testAuthIds) await service.auth.admin.deleteUser(id)
    for (const id of testOrganizationIds) await service.from('organizations').delete().eq('id', id)
    await Promise.all([superadmin.auth.signOut(), adminA.auth.signOut(), adminB.auth.signOut(), userA.auth.signOut(), userB.auth.signOut()])
  })

  await t.test('admin A no consulta datos de la universidad B ni auditoría', async () => {
    for (const table of ['profiles', 'incidents', 'equipment', 'zones', 'panic_alerts', 'licenses']) {
      const { data, error } = await adminA
        .from(table)
        .select('id')
        .eq('organization_id', orgB)
        .limit(1)
      assert.ok(error || (data ?? []).length === 0, `admin A leyó ${table} de B`)
    }

    const { data: auditRows, error: auditError } = await adminA.from('audit_logs').select('id').limit(1)
    assert.ok(auditError || (auditRows ?? []).length === 0, 'admin A pudo leer la bitácora')
  })

  await t.test('admin A no escala roles ni mueve perfiles y el trigger fuerza su universidad', async () => {
    for (const role of ['admin', 'superadmin']) {
      const { data, error } = await service.auth.admin.createUser({
        email: `${marker}-${role}@example.invalid`,
        password: `Temp-${randomUUID()}-Aa1!`,
        email_confirm: true,
        app_metadata: { organization_id: orgA },
      })
      assert.ok(!error && data.user)
      testAuthIds.push(data.user.id)
      const { data: roleUpdate, error: roleUpdateError } = await adminA
        .from('profiles')
        .update({ role })
        .eq('id', data.user.id)
        .select('id')
        .maybeSingle()
      assert.ok(roleUpdateError || !roleUpdate, `admin A promovió un perfil al rol ${role}`)
      const { data: movedProfile, error: movedProfileError } = await adminA
        .from('profiles')
        .update({ organization_id: orgB })
        .eq('id', data.user.id)
        .select('id')
        .maybeSingle()
      assert.ok(movedProfileError || !movedProfile, 'admin A movió el perfil a otra universidad')
      const { data: profile, error: profileError } = await service
        .from('profiles')
        .select('role, organization_id')
        .eq('id', data.user.id)
        .single()
      assert.ifError(profileError)
      assert.equal(profile.role, 'usuario')
      assert.equal(profile.organization_id, orgA)
    }

    const { data: ownRoleUpdate, error: roleError } = await adminA
      .from('profiles')
      .update({ role: 'superadmin' })
      .eq('id', adminAAuth.data.user!.id)
      .select('id')
    assert.ok(roleError || ownRoleUpdate.length === 0, 'admin A cambió su propio rol')

    const { data: ownMove, error: moveError } = await adminA
      .from('profiles')
      .update({ organization_id: orgB })
      .eq('id', adminAAuth.data.user!.id)
      .select('id')
    assert.ok(moveError || ownMove.length === 0, 'admin A movió su perfil a otra universidad')

    const { data, error } = await adminA
      .from('incidents')
      .insert({
        code: marker,
        type: 'seguridad',
        title: marker,
        priority: 'low',
        status: 'reportado',
        reported_by: normalAAuth.data.user!.id,
        organization_id: orgB,
      })
      .select('id, organization_id')
      .single()
    assert.ifError(error)
    assert.equal(data.organization_id, orgA)
    incidentIds.push(data.id)
  })

  await t.test('los RPC globales solo devuelven información al superadmin', async () => {
    const { data: platformData, error: platformError } = await superadmin.rpc('platform_stats')
    assert.ifError(platformError)
    assert.ok(platformData)

    const { data: orgResults, error: resultsError } = await superadmin.rpc('org_results', {
      p_from: new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10),
      p_to: new Date().toISOString().slice(0, 10),
    })
    assert.ifError(resultsError)
    assert.ok(Array.isArray(orgResults))
    assert.ok(orgResults.some((row: { organization_id?: string }) => row.organization_id === orgA))
    assert.ok(orgResults.some((row: { organization_id?: string }) => row.organization_id === orgB))

    const { error: forbidden } = await adminA.rpc('platform_stats')
    assert.ok(forbidden, 'admin A llamó platform_stats')
    const { data: hiddenResults, error: hiddenError } = await adminA.rpc('org_results', {
      p_from: '2000-01-01',
      p_to: '2100-01-01',
    })
    assert.ok(hiddenError || !hiddenResults || hiddenResults.length === 0)
  })

  await t.test('con licencia vencida se puede leer y enviar pánico, no modificar datos', async () => {
    const { data: license, error: licenseError } = await service
      .from('licenses')
      .select('id, status, end_date')
      .eq('organization_id', orgA)
      .order('end_date', { ascending: false })
      .limit(1)
      .single()
    assert.ifError(licenseError)
    const previousEndDate = license.end_date
    const previousStatus = license.status
    const { error: expiredError } = await service
      .from('licenses')
      .update({ status: 'activa', end_date: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10) })
      .eq('id', license.id)
    assert.ifError(expiredError)

    try {
      const { error: readError } = await adminA.from('incidents').select('id').eq('organization_id', orgA).limit(1)
      assert.ifError(readError)

      const blockedWrites = await Promise.all([
        adminA.from('incidents').insert({
          code: `${marker}-expired`,
          type: 'seguridad',
          title: marker,
          priority: 'low',
          status: 'reportado',
          reported_by: normalAAuth.data.user!.id,
        }),
        adminA.from('zones').insert({
          name: `${marker}-expired`,
          location: { type: 'Point', coordinates: [-90, 20] },
        }),
        adminA.from('equipment').insert({ name: marker, category: 'otro' }),
      ])
      assert.ok(blockedWrites.every((result) => result.error), 'se permitió una escritura con licencia vencida')

      const { data: panic, error: panicError } = await adminA
        .from('panic_alerts')
        .insert({
          user_id: normalAAuth.data.user!.id,
          location: { type: 'Point', coordinates: [-90, 20] },
          status: 'activo',
        })
        .select('id')
        .single()
      assert.ifError(panicError)
      panicIds.push(panic.id)
    } finally {
      const { error: restoreError } = await service
        .from('licenses')
        .update({ status: previousStatus, end_date: previousEndDate })
        .eq('id', license.id)
      assert.ifError(restoreError)
    }
  })

  await t.test('se respetan los cupos de usuarios y zonas', async () => {
    const { data: license, error: licenseError } = await service
      .from('licenses')
      .select('id, status, end_date, max_users, max_zones')
      .eq('organization_id', orgA)
      .order('end_date', { ascending: false })
      .limit(1)
      .single()
    assert.ifError(licenseError)
    const { count: userCount, error: usersError } = await service
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', orgA)
    assert.ifError(usersError)
    const { count: zoneCount, error: zonesError } = await service
      .from('zones')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', orgA)
    assert.ifError(zonesError)
    const currentUserCount = userCount ?? 0
    assert.ok(currentUserCount > 0)

    const oldLimits = { max_users: license.max_users, max_zones: license.max_zones }
    const { error: setActiveError } = await service
      .from('licenses')
      .update({
        status: 'activa',
        end_date: new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10),
        max_users: currentUserCount + 1,
        max_zones: Math.max(zoneCount ?? 0, 1),
      })
      .eq('id', license.id)
    assert.ifError(setActiveError)

    try {
      const { data: tempAuth, error: tempAuthError } = await service.auth.admin.createUser({
        email: `${marker}-quota@example.invalid`,
        password: `Temp-${randomUUID()}-Aa1!`,
        email_confirm: true,
        app_metadata: { organization_id: orgA },
      })
      assert.ok(!tempAuthError && tempAuth.user)
      testAuthIds.push(tempAuth.user.id)

      const { data: seededProfile, error: seededProfileError } = await service
        .from('profiles')
        .select('id')
        .eq('id', tempAuth.user.id)
        .maybeSingle()
      assert.ifError(seededProfileError)
      if (!seededProfile) {
        const { error: seedError } = await service.from('profiles').insert({
          id: tempAuth.user.id,
          full_name: marker,
          role: 'usuario',
          organization_id: orgA,
        })
        assert.ifError(seedError)
      }
      const { error: removeSeedError } = await service.from('profiles').delete().eq('id', tempAuth.user.id)
      assert.ifError(removeSeedError)
      const { error: setUserLimitError } = await service
        .from('licenses')
        .update({ max_users: currentUserCount })
        .eq('id', license.id)
      assert.ifError(setUserLimitError)

      const { error: userInsertError } = await service.from('profiles').insert({
        id: tempAuth.user.id,
        full_name: marker,
        role: 'usuario',
        organization_id: orgA,
      })
      assert.ok(userInsertError, 'se superó max_users')

      const firstZone = await service.from('zones').insert({
        name: `${marker}-quota-1`,
        location: { type: 'Point', coordinates: [-90, 20] },
        organization_id: orgA,
      }).select('id').maybeSingle()
      if (!firstZone.error && firstZone.data) zoneIds.push(firstZone.data.id)
      if ((zoneCount ?? 0) >= 1) {
        assert.ok(firstZone.error, 'se superó max_zones')
      } else {
        assert.ifError(firstZone.error)
        const secondZone = await service.from('zones').insert({
          name: `${marker}-quota-2`,
          location: { type: 'Point', coordinates: [-90, 20] },
          organization_id: orgA,
        }).select('id').maybeSingle()
        if (!secondZone.error && secondZone.data) zoneIds.push(secondZone.data.id)
        assert.ok(secondZone.error, 'se superó max_zones después de consumir el cupo')
      }
    } finally {
      const { error: restoreError } = await service
        .from('licenses')
        .update({ ...oldLimits, status: license.status, end_date: license.end_date })
        .eq('id', license.id)
      assert.ifError(restoreError)
    }
  })

  await t.test('la auditoría conserva el actor de los cambios privilegiados', async () => {
    const { data: license, error: licenseError } = await service
      .from('licenses')
      .select('id, notes')
      .eq('organization_id', orgA)
      .order('end_date', { ascending: false })
      .limit(1)
      .single()
    assert.ifError(licenseError)
    const previousNotes = license.notes
    const { error: changeError } = await superadmin
      .from('licenses')
      .update({ notes: marker })
      .eq('id', license.id)
    assert.ifError(changeError)

    try {
      const { data: log, error: auditError } = await superadmin
        .from('audit_logs')
        .select('user_id, table_name, action, record_id, new_data')
        .eq('user_id', superAuth.data.user!.id)
        .eq('table_name', 'licenses')
        .eq('record_id', license.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .single()
      assert.ifError(auditError)
      assert.equal(log.user_id, superAuth.data.user!.id)
      assert.equal(log.action, 'UPDATE')
      assert.equal((log.new_data as { notes?: string }).notes, marker)
    } finally {
      const { error: restoreError } = await superadmin.from('licenses').update({ notes: previousNotes }).eq('id', license.id)
      assert.ifError(restoreError)
    }
  })

  await t.test('audita altas de administrador, cambio de rol y borrado con el actor correcto', async () => {
    const orgCreate = await service
      .from('organizations')
      .insert({ name: marker, slug: marker, status: 'activa' })
      .select('id')
      .single()
    assert.ifError(orgCreate.error)
    testOrganizationIds.push(orgCreate.data.id)
    const { error: licenseError } = await service.from('licenses').insert({
      organization_id: orgCreate.data.id,
      plan: 'integration',
      status: 'activa',
      start_date: new Date().toISOString().slice(0, 10),
      end_date: new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10),
      max_users: 10,
      max_zones: 10,
    })
    assert.ifError(licenseError)

    const { data: adminAuth, error: adminAuthError } = await service.auth.admin.createUser({
      email: `${marker}-new-admin@example.invalid`,
      password: `Temp-${randomUUID()}-Aa1!`,
      email_confirm: true,
      app_metadata: { organization_id: orgCreate.data.id },
      user_metadata: { full_name: marker },
    })
    assert.ok(!adminAuthError && adminAuth.user)
    testAuthIds.push(adminAuth.user.id)
    const { error: roleUpdateError } = await superadmin
      .from('profiles')
      .update({ role: 'admin' })
      .eq('id', adminAuth.user.id)
    assert.ifError(roleUpdateError)

    const { data: adminCreateLog, error: adminLogError } = await superadmin
      .from('audit_logs')
      .select('user_id, table_name, action, record_id, new_data')
      .eq('user_id', superAuth.data.user!.id)
      .eq('table_name', 'profiles')
      .eq('record_id', adminAuth.user.id)
      .eq('action', 'UPDATE')
      .order('created_at', { ascending: false })
      .limit(1)
      .single()
    assert.ifError(adminLogError)
    assert.equal(adminCreateLog.user_id, superAuth.data.user!.id)
    assert.equal((adminCreateLog.new_data as { role?: string }).role, 'admin')

    const { data: userAuth, error: userAuthError } = await service.auth.admin.createUser({
      email: `${marker}-delete@example.invalid`,
      password: `Temp-${randomUUID()}-Aa1!`,
      email_confirm: true,
      app_metadata: { organization_id: orgA },
      user_metadata: { full_name: marker },
    })
    assert.ok(!userAuthError && userAuth.user)
    testAuthIds.push(userAuth.user.id)
    const { error: deleteError } = await adminA
      .from('profiles')
      .delete()
      .eq('id', userAuth.user.id)
    assert.ifError(deleteError)

    const { data: deletionLog, error: deletionLogError } = await superadmin
      .from('audit_logs')
      .select('user_id, table_name, action, record_id, old_data')
      .eq('user_id', adminAAuth.data.user!.id)
      .eq('table_name', 'profiles')
      .eq('record_id', userAuth.user.id)
      .eq('action', 'DELETE')
      .order('created_at', { ascending: false })
      .limit(1)
      .single()
    assert.ifError(deletionLogError)
    assert.equal(deletionLog.user_id, adminAAuth.data.user!.id)
    assert.equal((deletionLog.old_data as { full_name?: string }).full_name, marker)
  })
})
