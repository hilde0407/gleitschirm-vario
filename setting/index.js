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

const MAPERR = {
  EMPTY: 'Bitte einen Ort eintragen',
  NOT_FOUND: 'Ort nicht gefunden',
  GEOCODE: 'Ortssuche antwortet nicht',
  OVERPASS: 'Kartenserver überlastet oder Gebiet zu groß – bitte 5 km versuchen',
  NET: 'Kein Netz',
  OTHER: 'Fehler',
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
    // ---- Karte vorladen ----
    const ms = parse(g('map_state'))
    const maps = parse(g('map_idx')) || []
    const mapq = g('in_mapq')
    const mapr = g('in_mapr') || '5'
    let mtext = 'Noch keine Karte geladen.'
    let mcolor = MUTED
    if (ms && ms.status === 'pending') mtext = 'Karte wird geladen … (kann eine Minute dauern)'
    else if (ms && ms.status === 'ok') {
      mtext = 'Karte „' + ms.name + '“ geladen (' + ms.kb + ' KB). Sie wird beim nächsten Start der Uhren-App auf die Uhr übertragen.'
      mcolor = GREEN
    } else if (ms && ms.status === 'error') {
      mtext = 'Karte laden fehlgeschlagen: ' + (MAPERR[ms.code] || 'Fehler') + (ms.detail ? ' (' + ms.detail + ')' : '')
      mcolor = RED
    }
    const mapItems = [
      Text({ bold: true, style: { fontSize: '18px', margin: '22px 0 6px' } }, 'Karte für die Uhr'),
      Text({ paragraph: true, style: { fontSize: '13px', color: MUTED, marginBottom: '8px' } }, 'Lade das Fluggebiet vor dem Flug zu Hause (mit Internet). Die Uhr zeigt die Karte dann ohne Netz mit Straßen, Wegen, Wald, Wasser, Liften und Gipfeln, dazu deine Position und Spur. Es werden bis zu 4 Gebiete gespeichert.'),
      TextInput({ label: 'Ort oder Koordinaten', placeholder: 'z. B. Buchenberg Pfronten oder 47.608, 10.81', value: mapq, maxLength: 80, onChange: (v) => st.setItem('in_mapq', String(v || '').trim()) }),
      TextInput({ label: 'Radius in km (3, 5, 8 oder 12)', value: mapr, maxLength: 3, onChange: (v) => st.setItem('in_mapr', String(v || '').trim()) }),
      Button({
        label: 'Karte laden',
        style: { background: GREEN, color: 'white', borderRadius: '24px', margin: '10px 0' },
        onClick: () => st.setItem('map_req', JSON.stringify({ q: g('in_mapq') || mapq, r: Number(g('in_mapr') || mapr) || 5, ts: now() })),
      }),
      Text({ paragraph: true, style: { fontSize: '14px', color: mcolor, margin: '8px 0' } }, mtext),
    ]
    for (const m of maps)
      mapItems.push(
        Text({ paragraph: true, style: { fontSize: '13px', margin: '6px 0 0' } }, m.name + ' · Radius ' + m.r + ' km · ' + Math.round(m.len / 1000) + ' KB'),
        Button({ label: 'Entfernen', style: { borderRadius: '24px', margin: '2px 0' }, onClick: () => st.setItem('map_del_req', JSON.stringify({ id: m.id, ts: now() })) })
      )
    mapItems.push(Text({ paragraph: true, style: { fontSize: '12px', color: MUTED, marginTop: '10px' } }, 'Kartendaten © OpenStreetMap-Mitwirkende (ODbL).'))
    return View({ style: { padding: '12px 20px' } }, [Text({ bold: true, style: { fontSize: '18px', marginBottom: '8px' } }, 'Gleitschirm Vario – Meine Touren'), ...items, ...mapItems])
  },
})
