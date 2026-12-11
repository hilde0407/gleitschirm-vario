const D = globalThis.__dev || { width: 480, height: 480, shape: 1 }
export const px = (v) => Math.ceil((v / (globalThis.__dw || 466)) * D.width)
export const getDeviceInfo = () => ({ width: D.width, height: D.height, screenShape: D.shape, deviceName: 'Vorschau', keyNumber: 2 })
export const SCREEN_SHAPE_SQUARE = 0, SCREEN_SHAPE_ROUND = 1
export const replace = () => {}, push = () => {}, back = () => {}
export class Barometer { getAirPressure() { return globalThis.__hpa || 0 } getAltitude() { return 0 } }
export class Geolocation { start() {} stop() {} onChange() {} offChange() {} getStatus() { return globalThis.__gps ? 'A' : 'V' } getLatitude() { return 47.5712 } getLongitude() { return 10.3145 } }
export class Vibrator { start() {} stop() {} setMode() {} getType() { return {} } }
export const VIBRATOR_SCENE_DURATION = 1, VIBRATOR_SCENE_SHORT_STRONG = 2
export const pauseDropWristScreenOff = (o) => { (globalThis.__disp = globalThis.__disp || []).push(['pause', o]) }, resetDropWristScreenOff = () => { (globalThis.__disp = globalThis.__disp || []).push(['reset']) }, setPageBrightTime = (o) => { (globalThis.__disp = globalThis.__disp || []).push(['bright', o]) }, resetPageBrightTime = () => {}, setWakeUpRelaunch = () => {}, pausePalmScreenOff = () => {}, resetPalmScreenOff = () => {}
export const onGesture = () => {}, offGesture = () => {}, GESTURE_LEFT = 'l', GESTURE_RIGHT = 'r', GESTURE_UP = 'u', GESTURE_DOWN = 'd', onKey = () => {}, offKey = () => {}
export const writeFileSync = () => {}, readFileSync = () => '', rmSync = () => {}, statSync = () => null, mkdirSync = () => {}
const mem = {}
export class LocalStorage { getItem(k) { return k in mem ? mem[k] : null } setItem(k, v) { mem[k] = String(v) } removeItem(k) { delete mem[k] } }
export const create = () => new Proxy({}, { get: (t, k) => (k === "event" || k === "source" || k === "state" ? new Proxy({}, { get: () => 1 }) : () => 0) }), id = { PLAYER: 1 }
export const BasePage = (o) => Object.assign({ request: async () => ({ ok: false, code: 'NO_PHONE' }), call() {} }, o)
export const BaseApp = (o) => o
