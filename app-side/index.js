// Side-Service (läuft in der Zepp-App auf dem Handy). Einzige Stelle mit Netzwerk: fetch an die eingetragene Adresse von Meine Touren.
// Anmeldung: Die Einstellungsseite legt eine Anfrage „login_req“ im Einstellungsspeicher ab; dieser Dienst entfernt sie sofort,
// meldet an und behält nur den Sitzungsschlüssel (nie das Passwort).

import { BaseSideService, settingsLib } from '@zeppos/zml/base-side'
import { createApi } from '../lib/mtapi.js'
import * as Tr from '../lib/transfer.js'
import { createMap } from '../lib/mapbuild.js'
import { nearSites, groundElev } from '../lib/sites.js'
import { deliver, pingFlugbuch, sitesFromFlugbuch, airFromFlugbuch } from '../lib/direct.js'

const REQ_MAX_AGE = 10 * 60

const storage = {
  get: (k) => {
    const v = settingsLib.getItem(k)
    return v === undefined ? null : v
  },
  set: (k, v) => settingsLib.setItem(k, String(v)),
  remove: (k) => settingsLib.removeItem(k),
}

// Startplätze zuerst aus dem Flugbuch auf diesem Handy (falls gekoppelt), sonst aus OpenStreetMap
const fromFb = () => (storage.get('fb_key') ? (lat, lon, km, n, wind) => sitesFromFlugbuch((o) => fetch(o), storage.get('fb_key'), lat, lon, km, n, wind) : null)

const api = createApi({ fetch: (o) => fetch(o), storage })
const asm = Tr.createAssembler()

function takeRequest(key) {
  const raw = storage.get(key)
  if (!raw) return null
  storage.remove(key)
  try {
    const r = JSON.parse(raw)
    if (!r || typeof r !== 'object') return null
    if (typeof r.ts === 'number' && Date.now() / 1000 - r.ts > REQ_MAX_AGE) return null
    return r
  } catch (e) {
    return null
  }
}

async function handleSettings(key) {
  try {
    if (key === 'login_req') {
      const r = takeRequest('login_req')
      if (r) await api.login({ base: r.base, name: r.name, pw: r.pw })
    } else if (key === 'login2fa_req') {
      const r = takeRequest('login2fa_req')
      if (r) await api.login2fa(r.code)
    } else if (key === 'session_req') {
      const r = takeRequest('session_req')
      if (r) await api.useSession({ base: r.base, token: r.token })
    } else if (key === 'logout_req') {
      if (takeRequest('logout_req')) await api.logout()
    } else if (key === 'fb_ping_req') {
      if (takeRequest('fb_ping_req')) {
        storage.set('fb_state', JSON.stringify({ status: 'pending' }))
        try {
          await pingFlugbuch((o) => fetch(o), storage.get('fb_key'))
          storage.set('fb_state', JSON.stringify({ status: 'ok' }))
        } catch (e) {
          storage.set('fb_state', JSON.stringify({ status: 'error', code: (e && e.code) || 'OTHER' }))
        }
      }
    } else if (key === 'map_req') {
      await handleMapReq()
    } else if (key === 'map_del_req') {
      handleMapDel()
    }
  } catch (e) {
    // Zustand (mt_state) ist gesetzt; nichts loggen, was Schlüssel enthalten könnte.
  }
}

// ---- Vorgeladene Karten: Gebiet suchen, Daten holen, in Teilen an die Uhr liefern ----
const MAPS_KEY = 'map_idx'
const MAX_MAPS = 4
const MAP_RADII = [3, 5, 8, 12]

function mapIndex() {
  try {
    const v = JSON.parse(storage.get(MAPS_KEY) || '[]')
    return Array.isArray(v) ? v : []
  } catch (e) {
    return []
  }
}
const setMapState = (o) => storage.set('map_state', JSON.stringify(Object.assign({ ts: Math.floor(Date.now() / 1000) }, o)))

async function handleMapReq() {
  const r = takeRequest('map_req')
  if (!r) return
  const q = String(r.q || '').trim()
  if (!q) return setMapState({ status: 'error', code: 'EMPTY' })
  const rKm = MAP_RADII.indexOf(Number(r.r)) >= 0 ? Number(r.r) : 5
  setMapState({ status: 'pending' })
  try {
    const { map, text } = await createMap((o) => fetch(o), q, rKm)
    let idx = mapIndex().filter((m) => m.id !== map.id)
    idx.push({ id: map.id, name: map.name, lat: map.lat, lon: map.lon, r: map.r, len: text.length, sum: Tr.checksum(text) })
    while (idx.length > MAX_MAPS) storage.remove('map_d_' + idx.shift().id)
    storage.set('map_d_' + map.id, text)
    storage.set(MAPS_KEY, JSON.stringify(idx))
    setMapState({ status: 'ok', name: map.name, kb: Math.round(text.length / 1000) })
  } catch (e) {
    setMapState({ status: 'error', code: (e && e.code) || 'OTHER', detail: String((e && e.detail) || (e && e.message) || '').slice(0, 120) })
  }
}

function handleMapDel() {
  const r = takeRequest('map_del_req')
  if (!r) return
  const idx = mapIndex()
  storage.remove('map_d_' + r.id)
  storage.set(MAPS_KEY, JSON.stringify(idx.filter((m) => m.id !== r.id)))
}

function fail(res, e) {
  res(null, { ok: false, code: (e && e.code) || 'OTHER', detail: String((e && e.detail) || '').slice(0, 160) })
}

AppSideService(
  BaseSideService({
    onInit() {
      for (const k of ['login_req', 'login2fa_req', 'session_req', 'logout_req', 'map_req', 'map_del_req']) handleSettings(k)
    },
    onSettingsChange({ key, newValue }) {
      if (newValue) handleSettings(key)
    },
    onRequest(req, res) {
      const p = (req && req.params) || {}
      const m = req && req.method
      try {
        if (m === 'status.get') {
          const st = api.status()
          res(null, { ok: true, loggedIn: st.loggedIn, user: st.user, base: st.base })
        } else if (m === 'map.index') {
          res(null, { ok: true, maps: mapIndex() })
        } else if (m === 'map.get') {
          const text = storage.get('map_d_' + p.id)
          if (!text) return fail(res, { code: 'NO_MAP' })
          const parts = Tr.split(text)
          if (!(p.i >= 0 && p.i < parts.length)) return fail(res, { code: 'BAD_REQUEST' })
          res(null, { ok: true, data: parts[p.i], parts: parts.length })
        } else if (m === 'elev.get') {
          groundElev((o) => fetch(o), +p.lat, +p.lon, fromFb()).then(
            (r) => res(null, Object.assign({ ok: true }, r)),
            (e) => fail(res, e)
          )
        } else if (m === 'sites.near') {
          nearSites((o) => fetch(o), +p.lat, +p.lon, 25, 2500, fromFb()).then(
            (r) => res(null, Object.assign({ ok: true }, r)),
            (e) => fail(res, e)
          )
        } else if (m === 'air.check') {
          airFromFlugbuch((o) => fetch(o), storage.get('fb_key'), +p.lat, +p.lon, +p.alt, p.gnd == null ? undefined : +p.gnd).then(
            (r) => res(null, Object.assign({ ok: true }, r)),
            (e) => fail(res, e)
          )
        } else if (m === 'upload.begin') {
          Tr.begin(asm, p)
          res(null, { ok: true })
        } else if (m === 'upload.part') {
          const r = Tr.part(asm, p)
          res(null, { ok: true, n: r.n })
        } else if (m === 'upload.finish') {
          const job = Tr.finish(asm, p)
          // Zuerst direkt ans Flugbuch auf diesem Handy (wenn gekoppelt), sonst bzw. ersatzweise an „Meine Touren“
          deliver((o) => fetch(o), storage.get('fb_key'), job.text, (g) => api.uploadGpx(g)).then(
            (r) => {
              Tr.finishDone(asm, p.id)
              res(null, Object.assign({ ok: true }, r))
            },
            (e) => fail(res, e)
          )
        } else {
          fail(res, { code: 'BAD_REQUEST' })
        }
      } catch (e) {
        fail(res, e)
      }
    },
    onRun() {},
    onDestroy() {},
  })
)
