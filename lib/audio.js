import { create, id } from '@zos/media'
import { Vibrator, VIBRATOR_SCENE_DURATION, VIBRATOR_SCENE_SHORT_STRONG } from '@zos/sensor'
import { toneFor } from './vario.js'

// Töne (MP3 aus assets/raw) + Vibration. Fehler werden nie geworfen, sondern
// in this.error gemerkt, damit die App weiterläuft und es anzeigen kann.
export class Feedback {
  constructor() {
    this.player = null
    this.vibrator = null
    this.error = ''
    this.nextToneAt = 0
    this.nextAlarmAt = 0
    this.nextBuzzAt = 0
    this.sound = true
    this.vibe = true
    this.volume = 80
  }

  init(cfg) {
    this.apply(cfg)
    try {
      this.player = create(id.PLAYER)
      this.player.addEventListener(this.player.event.PREPARE, (ok) => {
        try { if (ok) this.player.start() } catch (e) { this.error = 'start: ' + e }
      })
      this.player.setVolume(this.volume)
    } catch (e) {
      this.error = 'Audio: ' + e
      this.player = null
    }
    try { this.vibrator = new Vibrator() } catch (e) { this.vibrator = null }
  }

  apply(cfg) {
    this.sound = !!cfg.sound
    this.vibe = !!cfg.vibe
    this.volume = cfg.volume
    try { if (this.player) this.player.setVolume(this.volume) } catch (e) {}
  }

  play(file) {
    if (!this.player || !this.sound) return
    try {
      this.player.stop()
      this.player.setSource(this.player.source.FILE, { file })
      this.player.prepare()
    } catch (e) {
      this.error = 'Play: ' + e
    }
  }

  buzz(strong) {
    if (!this.vibrator || !this.vibe) return
    try {
      this.vibrator.stop()
      this.vibrator.setMode(strong ? VIBRATOR_SCENE_DURATION : VIBRATOR_SCENE_SHORT_STRONG)
      this.vibrator.start()
    } catch (e) {}
  }

  // alle ~100 ms aufrufen
  tick(now, vario, alertLevel, kind) {
    if (alertLevel === 2) {
      if (now >= this.nextAlarmAt) {
        this.play(kind === 'ceil' ? 'raw/alarm_ceil.mp3' : kind === 'floor' ? 'raw/alarm_floor.mp3' : kind === 'sink' ? 'raw/alarm_sink.mp3' : 'raw/alarm.mp3')
        this.buzz(true)
        this.nextAlarmAt = now + 1400
      }
      return
    }
    if (alertLevel === 1) {
      if (now >= this.nextBuzzAt) {
        this.buzz(false)
        this.nextBuzzAt = now + 3000
      }
    }
    const t = toneFor(vario)
    if (t && now >= this.nextToneAt) {
      this.play(t.file)
      this.nextToneAt = now + t.interval
    }
  }

  destroy() {
    try { if (this.player) { this.player.stop(); this.player.release && this.player.release() } } catch (e) {}
    try { if (this.vibrator) this.vibrator.stop() } catch (e) {}
  }
}
