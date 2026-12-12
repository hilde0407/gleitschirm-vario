// Side-Service (läuft in der Zepp-App auf dem Handy). Einzige Stelle mit Netzwerk: fetch an die eingetragene Adresse von Meine Touren.
// Anmeldung: Die Einstellungsseite legt eine Anfrage „login_req“ im Einstellungsspeicher ab; dieser Dienst entfernt sie sofort,
// meldet an und behält nur den Sitzungsschlüssel (nie das Passwort).

import { BaseSideService, settingsLib } from '@zeppos/zml/base-side'
import { createApi } from '../lib/mtapi.js'
import * as Tr from '../lib/transfer.js'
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
    }
  } catch (e) {
    // Zustand (mt_state) ist gesetzt; nichts loggen, was Schlüssel enthalten könnte.
  }
}

function fail(res, e) {
  res(null, { ok: false, code: (e && e.code) || 'OTHER', detail: String((e && e.detail) || '').slice(0, 160) })
}

AppSideService(
  BaseSideService({
    onInit() {
      // Die Kartenansicht der Uhr ist entfernt: früher geladene Kartenausschnitte aus dem Speicher der Zepp-App löschen
      try {
        const old = JSON.parse(storage.get('map_idx') || '[]')
        for (const m of old) storage.remove('map_d_' + m.id)
        for (const k of ['map_idx', 'map_state', 'map_req', 'map_del_req', 'in_mapq', 'in_mapr']) storage.remove(k)
      } catch (e) { /* nichts da */ }
      for (const k of ['login_req', 'login2fa_req', 'session_req', 'logout_req']) handleSettings(k)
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
