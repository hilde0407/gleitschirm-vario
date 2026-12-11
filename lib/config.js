import { LocalStorage } from '@zos/storage'

export const DEFAULTS = {
  ceiling: 3000, // Obergrenze in m MSL (0 = aus)
  margin: 150, // Vorwarnabstand in m
  floor: 0, // Untergrenze in m MSL (0 = aus)
  sinkWarn: 5, // starkes Sinken ab m/s (0 = aus)
  qnh: 1013.25, // hPa
  calAlt: 500, // Ziel-Höhe für die Kalibrierung in m
  sound: 1, // Vario-Töne
  volume: 80, // 0..100
  vibe: 1, // Vibration bei Warnungen
  autoCal: 1, // Höhe beim Start am Boden automatisch kalibrieren (Platzhöhe bzw. Geländehöhe über das Handy)
  airWarn: 1, // Luftraumwarnung über das Flugbuch am Handy (nur während der Aufzeichnung)
  screenOn: 1, // Bildschirm im Flug dauerhaft an (0 = Uhr schaltet wie gewohnt ab)
  auto: 0, // Automatik: nach „scharf stellen“ Start und Landung selbst erkennen, Aufzeichnung beginnt und endet von selbst
  lead: 2, // Vorlauf vor dem Abheben in Minuten (bleibt in der Aufzeichnung)
  tail: 2, // Nachlauf nach der Landung in Minuten
}

const KEY = 'cfg_v1'
let storage = null
let mem = null

function st() {
  if (!storage) {
    try { storage = new LocalStorage() } catch (e) { storage = null }
  }
  return storage
}

export function loadConfig() {
  const cfg = Object.assign({}, DEFAULTS)
  try {
    const s = st()
    const raw = s && s.getItem(KEY)
    if (raw) Object.assign(cfg, JSON.parse(raw))
    else if (mem) Object.assign(cfg, mem)
  } catch (e) {}
  return cfg
}

export function saveConfig(cfg) {
  mem = Object.assign({}, cfg)
  try {
    const s = st()
    if (s) s.setItem(KEY, JSON.stringify(cfg))
  } catch (e) {}
}
