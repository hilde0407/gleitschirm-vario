// Einstellungsseite in der Zepp-App (Handy): Adresse von Meine Touren und Anmeldung.
// Diese Seite kann selbst nichts im Netz abrufen. Sie legt Anfragen im Einstellungsspeicher ab; der Side-Service (app-side/index.js)
// holt sie sofort ab, entfernt sie und meldet an. Das Passwort wird nur im Arbeitsspeicher dieser Seite gehalten und einmalig
// in der Anfrage übergeben – gespeichert bleibt nur der Sitzungsschlüssel.

const RED = '#b3362b'
const MUTED = '#56655b'
const GREEN = '#2e7d4f'

const ERR = {
  NET: 'Server nicht erreichbar',
  LOGIN: 'Name oder Passwort stimmt nicht',
  RATE: 'Zu viele Versuche – bitte kurz warten',
  CODE: 'Der Code stimmt nicht',
  BASE_EMPTY: 'Bitte die Adresse eintragen',
  BASE_INVALID: 'Die Adresse ist ungültig',
  NO_SESSION: 'Keine Sitzung vom Server erhalten',
  AUTH: 'Anmeldung nicht möglich',
  BAD_SESSION: 'Sitzungsschlüssel ungültig',
}

function parse(s) {
  try {
    return s ? JSON.parse(s) : null
  } catch (e) {
    return null
  }
}
const now = () => Math.floor(Date.now() / 1000)

AppSettingsPage({
  state: { pw: '', props: null },

  build(props) {
    this.state.props = props
    const st = props.settingsStorage
    const g = (k) => st.getItem(k) || ''
    const state = parse(g('mt_state')) || { status: 'none' }
    const user = parse(g('mt_user'))
    const loggedIn = !!g('mt_session')
    const base = g('in_base') || g('mt_base')
    const name = g('in_name') || g('mt_name')

    let text = 'Nicht angemeldet.'
    let color = MUTED
    if (state.status === 'ok' && loggedIn) {
      text = 'Angemeldet als ' + ((user && user.name) || name) + '. Flüge werden nach der Landung automatisch hochgeladen.'
      color = GREEN
    } else if (state.status === 'pending') text = 'Anmeldung läuft …'
    else if (state.status === 'need2fa') text = 'Bitte den Code aus der Authenticator-App eintragen.'
    else if (state.status === 'expired') {
      text = 'Die Anmeldung ist abgelaufen. Bitte neu anmelden.'
      color = RED
    } else if (state.status === 'error') {
      text = 'Anmeldung fehlgeschlagen: ' + (ERR[state.code] || 'Fehler') + (state.detail ? ' (' + state.detail + ')' : '')
      color = RED
    }

    const items = [
      Text({ paragraph: true, style: { fontSize: '13px', color: MUTED, marginBottom: '10px' } }, 'Flüge deiner Uhr werden nach der Landung an deinen Server „Meine Touren“ geschickt (Sportart Gleitschirm) und erscheinen dann im Flugbuch.'),
      TextInput({
        label: 'Adresse von Meine Touren',
        placeholder: 'https://meine-touren.example.ts.net',
        value: base,
        maxLength: 200,
        onChange: (v) => st.setItem('in_base', String(v || '').trim()),
      }),
      TextInput({ label: 'Name', value: name, maxLength: 40, onChange: (v) => st.setItem('in_name', String(v || '').trim()) }),
      TextInput({
        label: 'Passwort' + (this.state.pw ? ' ✓' : ''),
        value: '',
        maxLength: 200,
        onChange: (v) => {
          this.state.pw = String(v || '')
        },
      }),
      Button({
        label: 'Anmelden',
        style: { background: GREEN, color: 'white', borderRadius: '24px', margin: '10px 0' },
        onClick: () => {
          const pw = this.state.pw
          this.state.pw = ''
          st.setItem('login_req', JSON.stringify({ base: g('in_base') || base, name: g('in_name') || name, pw, ts: now() }))
        },
      }),
    ]
    if (state.status === 'need2fa')
      items.push(TextInput({ label: 'Code (Authenticator-App)', value: '', maxLength: 20, onChange: (v) => st.setItem('login2fa_req', JSON.stringify({ code: String(v || ''), ts: now() })) }))
    items.push(Text({ paragraph: true, style: { fontSize: '14px', color, margin: '8px 0' } }, text))
    if (loggedIn)
      items.push(Button({ label: 'Abmelden', style: { borderRadius: '24px', margin: '6px 0' }, onClick: () => st.setItem('logout_req', JSON.stringify({ ts: now() })) }))
    items.push(
      Text({ paragraph: true, style: { fontSize: '12px', color: MUTED, marginTop: '16px' } }, 'Das Passwort wird nicht gespeichert, nur ein Sitzungsschlüssel. Ein Konto mit Schreibrechten ist nötig.')
    )
    // ---- Direkt ans Flugbuch auf diesem Handy ----
    const fs = parse(g('fb_state'))
    const fkey = g('fb_key')
    let ftext = fkey ? 'Code hinterlegt. Mit „Verbindung testen“ prüfen (Flugbuch muss geöffnet sein).' : 'Noch nicht gekoppelt.'
    let fcolor = MUTED
    if (fs && fs.status === 'pending') ftext = 'Prüfe …'
    else if (fs && fs.status === 'ok') { ftext = 'Verbunden: Flüge gehen direkt ans Flugbuch.'; fcolor = GREEN }
    else if (fs && fs.status === 'error') {
      ftext = fs.code === 'KEY' ? 'Flugbuch gefunden, aber der Code stimmt nicht.' : 'Flugbuch nicht erreichbar. Bitte die Flugbuch-App auf diesem Handy öffnen und erneut testen.'
      fcolor = RED
    }
    items.push(
      Text({ bold: true, style: { fontSize: '18px', margin: '22px 0 6px' } }, 'Direkt ans Flugbuch'),
      Text({ paragraph: true, style: { fontSize: '13px', color: MUTED, marginBottom: '8px' } }, 'Läuft die Flugbuch-App auf diesem Handy, kommen die Flüge der Uhr ohne Server direkt dort an. Code aus dem Flugbuch eintragen (Mehr › Uhr koppeln). Ist das Flugbuch beim Senden nicht geöffnet, geht der Flug ersatzweise an „Meine Touren“ (falls angemeldet) oder bleibt auf der Uhr.'),
      TextInput({ label: 'Kopplungs-Code (6 Ziffern)', value: fkey, maxLength: 12, onChange: (v) => { st.setItem('fb_key', String(v || '').replace(/\D/g, '')); st.setItem('fb_state', '') } }),
      Text({ paragraph: true, style: { fontSize: '14px', color: fcolor, margin: '8px 0' } }, ftext),
      Button({ label: 'Verbindung testen', style: { borderRadius: '24px', margin: '6px 0' }, onClick: () => st.setItem('fb_ping_req', JSON.stringify({ ts: now() })) })
    )
    return View({ style: { padding: '12px 20px' } }, [Text({ bold: true, style: { fontSize: '18px', marginBottom: '8px' } }, 'Gleitschirm Vario – Meine Touren'), ...items])
  },
})
