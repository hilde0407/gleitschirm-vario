// Anbindung an Meine Touren (läuft im Side-Service der Zepp-App auf dem Handy). Aus der Touren-App übernommen, nur Anmeldung und Flug-Upload.
// damit genau dieser Code in Node gegen einen echten Meine-Touren-Server getestet werden kann (tests/run.js).
//
// Gespeichert (settingsStorage der Zepp-App): mt_base, mt_name, mt_session (Sitzungsschlüssel), mt_user, mt_state, mt_ticket (nur während 2FA).
// Nie gespeichert: das Passwort. Nie geloggt: Schlüssel, Passwort, Kopfzeilen.

import { normalizeBase, apiUrl, extractSession, cleanSessionInput, authHeaders, parseBody, detailOf, errorCode, codeErr } from './server.js'

export const TIMEOUT = 20000
export const UPLOAD_TIMEOUT = 60000

export function createApi({ fetch, storage, now }) {
  const clock = now || (() => new Date())
  const get = (k) => storage.get(k)
  const getJson = (k) => {
    try {
      const v = storage.get(k)
      return v ? JSON.parse(v) : null
    } catch (e) {
      return null
    }
  }
  const setJson = (k, v) => storage.set(k, JSON.stringify(v))

  function setState(status, extra) {
    setJson('mt_state', Object.assign({ status, ts: Math.floor(clock().getTime() / 1000) }, extra || {}))
  }

  function clearSession(status, extra) {
    storage.remove('mt_session')
    storage.remove('mt_ticket')
    storage.remove('mt_user')
    setState(status || 'none', extra)
  }

  async function raw(base, method, path, { token, json, timeout } = {}) {
    let res
    try {
      res = await fetch({
        url: apiUrl(base, path),
        method,
        headers: authHeaders(token, json !== undefined),
        body: json !== undefined ? JSON.stringify(json) : undefined,
        timeout: timeout || TIMEOUT,
      })
    } catch (e) {
      if (e && e.code === 'BAD_PATH') throw e
      throw codeErr('NET')
    }
    const status = Number(res && res.status)
    return { status, headers: res && res.headers, body: parseBody(res && res.body), rawBody: res && res.body }
  }

  /** Aufruf mit gespeicherter Sitzung. 401 → Sitzung vergessen. */
  async function call(method, path, json, timeout) {
    const base = get('mt_base')
    const token = get('mt_session')
    if (!base || !token) throw codeErr('NO_LOGIN')
    const r = await raw(base, method, path, { token, json, timeout })
    if (r.status === 401) {
      clearSession('expired')
      throw codeErr('AUTH')
    }
    if (!(r.status >= 200 && r.status < 300)) throw codeErr(errorCode(r.status), detailOf(r.rawBody))
    return r.body
  }

  async function finishLogin(base, name, r) {
    const tok = extractSession(r.headers)
    if (!tok) {
      setState('error', { code: 'NO_SESSION' })
      throw codeErr('NO_SESSION')
    }
    storage.set('mt_base', base)
    storage.set('mt_session', tok)
    storage.remove('mt_ticket')
    const me = await raw(base, 'GET', '/api/me', { token: tok })
    const u = me.body && me.body.user
    if (me.status !== 200 || !u) {
      clearSession('error', { code: 'AUTH' })
      throw codeErr('AUTH')
    }
    const user = { name: String(u.name || name || ''), role: String(u.role || '') }
    setJson('mt_user', user)
    setState('ok', { user })
    return { ok: true, user }
  }

  const api = {
    /** Anmeldung mit Name und Passwort (das Passwort lebt nur in diesem Aufruf). */
    async login({ base: rawBase, name, pw }) {
      let base
      try {
        base = normalizeBase(rawBase).base
      } catch (e) {
        setState('error', { code: e.code })
        throw e
      }
      // Neue Anmeldung: alte Sitzung vergessen, damit ein Schlüssel nie an eine andere (neu eingetragene) Adresse geht
      storage.remove('mt_session')
      storage.remove('mt_user')
      storage.remove('mt_ticket')
      storage.set('mt_base', base)
      storage.set('mt_name', String(name || '').trim())
      setState('pending')
      let r
      try {
        r = await raw(base, 'POST', '/api/login', { json: { name: String(name || '').trim(), password: String(pw || '') } })
      } catch (e) {
        setState('error', { code: e.code || 'NET' })
        throw e
      }
      if (r.status === 401 || r.status === 429 || r.status !== 200) {
        const code = r.status === 429 ? 'RATE' : r.status === 401 ? 'LOGIN' : errorCode(r.status)
        setState('error', { code, detail: detailOf(r.rawBody) })
        throw codeErr(code, detailOf(r.rawBody))
      }
      if (r.body && r.body.need_2fa) {
        storage.set('mt_ticket', String(r.body.ticket || ''))
        setState('need2fa')
        return { need2fa: true }
      }
      return finishLogin(base, name, r)
    },

    async login2fa(code) {
      const base = get('mt_base')
      const ticket = get('mt_ticket')
      if (!base || !ticket) {
        setState('error', { code: 'NO_LOGIN' })
        throw codeErr('NO_LOGIN')
      }
      const r = await raw(base, 'POST', '/api/login/2fa', { json: { ticket, code: String(code || '').trim() } })
      if (r.status !== 200) {
        setState('need2fa', { code: 'CODE', detail: detailOf(r.rawBody) })
        throw codeErr('CODE', detailOf(r.rawBody))
      }
      return finishLogin(base, get('mt_name'), r)
    },

    /** Von Hand eingetragener Sitzungsschlüssel (Ausweg, falls die Plattform Set-Cookie nicht herausgibt). */
    async useSession({ base: rawBase, token }) {
      const base = normalizeBase(rawBase).base
      const tok = cleanSessionInput(token)
      if (!tok) {
        setState('error', { code: 'BAD_SESSION' })
        throw codeErr('BAD_SESSION')
      }
      const me = await raw(base, 'GET', '/api/me', { token: tok })
      const u = me.body && me.body.user
      if (me.status !== 200 || !u) {
        setState('error', { code: 'BAD_SESSION' })
        throw codeErr('BAD_SESSION')
      }
      storage.set('mt_base', base)
      storage.set('mt_session', tok)
      const user = { name: String(u.name || ''), role: String(u.role || '') }
      setJson('mt_user', user)
      setState('ok', { user })
      return { ok: true, user }
    },

    async logout() {
      const base = get('mt_base')
      const token = get('mt_session')
      if (base && token) {
        try {
          await raw(base, 'POST', '/api/logout', { token, json: {} })
        } catch (e) {
          /* offline abmelden: Schlüssel trotzdem vergessen */
        }
      }
      clearSession('none')
      return { ok: true }
    },

    status() {
      return { base: get('mt_base') || '', loggedIn: !!get('mt_session'), user: getJson('mt_user'), state: getJson('mt_state') }
    },

    /** Flug als GPX hochladen (Sportart Gleitschirm). Meine Touren erkennt doppelte Uploads selbst (Tour-ID aus der Startzeit). */
    async uploadGpx(gpx) {
      const res = await call('POST', '/api/record/upload', { gpx: String(gpx), sport: 'paraglide' }, UPLOAD_TIMEOUT)
      const id = res && res.id
      if (!id) throw codeErr('SERVER', 'keine Tour-ID')
      return { id: String(id), dup: !!res.dup }
    },
  }
  return api
}
