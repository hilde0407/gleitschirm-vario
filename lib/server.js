// Hilfen für die Verbindung zu Meine Touren (Side-Service auf dem Handy). Keine Netzwerkzugriffe hier – nur Prüfen und Umformen.
// Sicherheit: Es gibt nur die eine, vom Nutzer eingetragene Serveradresse; Passwörter werden nie gespeichert, nur der Sitzungsschlüssel
// (Cookie „kh_session“ von Meine Touren, app/auth.py). Nichts hier schreibt Schlüssel in Logs.

export const COOKIE = 'kh_session'

/**
 * Serveradresse aufräumen (wie im Tagebuch, Import.MT.base): ohne Schema wird https angenommen; übrig bleiben Schema, Rechner, Port
 * und – für Server hinter einem Pfad – der Pfad ohne abschließenden Schrägstrich. Gibt {base, insecure} zurück oder wirft mit code.
 */
export function normalizeBase(raw) {
  let s = String(raw || '').trim()
  if (!s) throw codeErr('BASE_EMPTY')
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'https://' + s
  const m = /^(https?):\/\/(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(:\d{1,5})?(\/[^?#]*)?(?:[?#].*)?$/i.exec(s)
  if (!m) throw codeErr('BASE_INVALID')
  const scheme = m[1].toLowerCase()
  const host = m[2].toLowerCase()
  if (!host || host.startsWith('.') || host.endsWith('.') || host.includes('..')) throw codeErr('BASE_INVALID')
  if (m[3] && Number(m[3].slice(1)) > 65535) throw codeErr('BASE_INVALID')
  let path = (m[4] || '').replace(/\/+$/, '')
  if (/\/api(\/|$)/.test(path)) path = path.replace(/\/api(\/.*)?$/, '') // jemand hat eine API-Adresse eingetragen
  return { base: `${scheme}://${host}${m[3] || ''}${path}`, insecure: scheme === 'http' }
}

/** Adresse eines API-Pfads. Nur Pfade dieses Servers (beginnen mit /api/), damit nie eine fremde Adresse entsteht. */
export function apiUrl(base, path) {
  if (!/^\/api\/[A-Za-z0-9/_\-.?=&%,]*$/.test(path)) throw codeErr('BAD_PATH')
  return base + path
}

/** Sitzungsschlüssel aus den Antwort-Kopfzeilen (Set-Cookie). Kopfzeilen können je nach Plattform als Objekt mit beliebiger
 *  Groß-/Kleinschreibung, als Liste oder als zusammengefügte Zeichenkette kommen. */
export function extractSession(headers) {
  if (!headers) return null
  const vals = []
  const add = (v) => {
    if (v == null) return
    if (Array.isArray(v)) v.forEach(add)
    else vals.push(String(v))
  }
  if (typeof headers.get === 'function') {
    try {
      if (typeof headers.getSetCookie === 'function') add(headers.getSetCookie())
      add(headers.get('set-cookie'))
    } catch (e) {
      /* weiter mit dem Objekt */
    }
  }
  if (typeof headers === 'string') add(headers)
  else if (typeof headers === 'object')
    for (const k of Object.keys(headers)) if (k.toLowerCase() === 'set-cookie') add(headers[k])
  const re = new RegExp('(?:^|[\\s,;])' + COOKIE + '=([A-Za-z0-9_\\-]{20,200})')
  for (const v of vals) {
    const m = re.exec(v)
    if (m) return m[1]
  }
  return null
}

/** Sitzungsschlüssel, den jemand von Hand einträgt („kh_session=…“ oder nur der Wert). */
export function cleanSessionInput(s) {
  let t = String(s || '').trim()
  const m = new RegExp(COOKIE + '=([^;\\s]+)').exec(t)
  if (m) t = m[1]
  return /^[A-Za-z0-9_\-]{20,200}$/.test(t) ? t : null
}

export function authHeaders(token, json) {
  const h = { Accept: 'application/json' }
  if (token) h.Cookie = `${COOKIE}=${token}`
  if (json) h['Content-Type'] = 'application/json'
  return h
}

/** Antwortkörper als Objekt (Zepp: „res.body ist auf manchen Modellen ein JSON-String“). */
export function parseBody(body) {
  if (body == null || body === '') return null
  if (typeof body === 'object') return body
  try {
    return JSON.parse(String(body))
  } catch (e) {
    return { _text: String(body).slice(0, 300) }
  }
}

/** Fehlertext von FastAPI ({"detail": "..."}) – höchstens 160 Zeichen, nie mit Schlüsseln. */
export function detailOf(body) {
  const b = parseBody(body)
  let d = b && (b.detail || b._text)
  if (Array.isArray(d)) d = d.map((x) => x && x.msg).filter(Boolean).join('; ')
  d = String(d || '').replace(/kh_session=[^;\s]+/g, 'kh_session=…')
  return d.length > 160 ? d.slice(0, 159) + '…' : d
}

/** HTTP-Status → Fehlercode für die Uhr (die Uhr übersetzt den Code). */
export function errorCode(status) {
  if (status === 401) return 'AUTH'
  if (status === 403) return 'FORBIDDEN'
  if (status === 404) return 'NOT_FOUND'
  if (status === 413) return 'TOO_LARGE'
  if (status === 429) return 'RATE'
  if (status === 400) return 'BAD_REQUEST'
  if (status >= 500) return 'SERVER'
  return 'HTTP'
}

export function codeErr(code, detail) {
  const e = new Error(detail || code)
  e.code = code
  if (detail) e.detail = detail
  return e
}
