import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parsePoint } from '../api/mappers.ts'

function ewkbPointHex(lng: number, lat: number, withSrid = true, littleEndian = true): string {
  const bytes = new Uint8Array(withSrid ? 25 : 21)
  const view = new DataView(bytes.buffer)
  bytes[0] = littleEndian ? 1 : 0
  view.setUint32(1, withSrid ? 0x20000001 : 1, littleEndian)
  if (withSrid) view.setUint32(5, 4326, littleEndian)
  const at = withSrid ? 9 : 5
  view.setFloat64(at, lng, littleEndian)
  view.setFloat64(at + 8, lat, littleEndian)
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('').toUpperCase()
}

test('parsePoint lee EWKB hexadecimal con SRID (PostgREST geography)', () => {
  const hex = ewkbPointHex(-90.0036, 20.5873)
  assert.equal(hex.slice(0, 18), '0101000020E6100000')
  assert.equal(hex.length, 50)
  assert.deepEqual(parsePoint(hex), { lat: 20.5873, lng: -90.0036 })
})

test('parsePoint lee EWKB sin SRID y en big endian', () => {
  assert.deepEqual(parsePoint(ewkbPointHex(-90.0036, 20.5873, false)), {
    lat: 20.5873,
    lng: -90.0036,
  })
  assert.deepEqual(parsePoint(ewkbPointHex(-90.0036, 20.5873, true, false)), {
    lat: 20.5873,
    lng: -90.0036,
  })
})

test('parsePoint acepta GeoJSON, JSON en texto y arrays [lng, lat]', () => {
  const point = { type: 'Point', coordinates: [-90.0036, 20.5873] }
  assert.deepEqual(parsePoint(point), { lat: 20.5873, lng: -90.0036 })
  assert.deepEqual(parsePoint(JSON.stringify(point)), { lat: 20.5873, lng: -90.0036 })
  assert.deepEqual(parsePoint([-90.0036, 20.5873]), { lat: 20.5873, lng: -90.0036 })
})

test('parsePoint devuelve null para valores nulos, inválidos o de otro tipo', () => {
  assert.equal(parsePoint(null), null)
  assert.equal(parsePoint(undefined), null)
  assert.equal(parsePoint(''), null)
  assert.equal(parsePoint('{no es json'), null)
  assert.equal(parsePoint('0101000020E610'), null)
  assert.equal(parsePoint('0102000020E61000000200000000000000000024400000000000003440'), null)
  assert.equal(parsePoint({ type: 'Point', coordinates: ['x', 20] }), null)
})
