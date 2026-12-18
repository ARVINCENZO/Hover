import { SPEECH_BANDS } from './speech-spectrum.js'

// A pair of ruled surfaces around the microphone. Each strand follows the
// same set of cubic spans, interpolated between a front and back edge.
const TAU = Math.PI * 2
const mix = (a, b, t) => a + (b - a) * t
const azure = [
  [0, '#598ee000'], [0.09, '#598ee032'], [0.19, '#598ee0bb'], [0.31, '#77caed'],
  [0.38, '#77caed'], [0.48, '#598ee0'], [0.56, '#598ee08c'], [0.67, '#77caed'],
  [0.75, '#366bb4'], [0.86, '#598ee0ac'], [0.96, '#598ee029'], [1, '#598ee000'],
]
const pearl = [
  [0, '#598ee000'], [0.12, '#598ee034'], [0.27, '#366bb48a'], [0.38, '#77caed'],
  [0.49, '#598ee0c2'], [0.58, '#598ee03e'], [0.69, '#366bb4db'], [0.78, '#77caed'],
  [0.89, '#366bb478'], [1, '#598ee000'],
]

const violet = [
  [0, '#695ac700'], [0.1, '#8f80de55'], [0.25, '#7461c4da'], [0.39, '#b6a2f0'],
  [0.54, '#7559c8'], [0.68, '#a597eb'], [0.81, '#5f51acdd'], [0.95, '#8d7fdd40'],
  [1, '#695ac700'],
]
const lilac = [
  [0, '#8d80d500'], [0.16, '#a58dea66'], [0.31, '#644dbda8'], [0.47, '#a78ce9'],
  [0.61, '#7860c177'], [0.76, '#8b6ed7dd'], [0.92, '#715fb77a'], [1, '#8d80d500'],
]

const cacheMap = new WeakMap()

function getCache(canvas, g, w, h, d, style) {
  let c = cacheMap.get(canvas)
  if (c && c.w === w && c.h === h && c.d === d && c.style === style) return c
  const output = style === 'output'
  const room = style !== 'ribbon'
  const glow = g.createRadialGradient(0.54, 0.48, 0, 0.54, 0.48, 0.47)
  glow.addColorStop(0, output ? '#b199ec38' : '#6cbff831')
  glow.addColorStop(0.5, output ? '#ac96df1c' : '#78b9ee18')
  glow.addColorStop(1, '#89b2ec00')
  const frontGrad = g.createLinearGradient(0, 0, w, 0)
  for (const [position, color] of (output ? violet : azure)) frontGrad.addColorStop(position, color)
  const backGrad = g.createLinearGradient(0, 0, w, 0)
  for (const [position, color] of (output ? lilac : pearl)) backGrad.addColorStop(position, color)
  let dustLayer = null
  if (typeof document !== 'undefined') {
    dustLayer = document.createElement('canvas')
    dustLayer.width = Math.round(w * d)
    dustLayer.height = Math.round(h * d)
    const dg = dustLayer.getContext('2d')
    if (dg) {
      dg.setTransform(d, 0, 0, d, 0, 0)
      let seed = 871
      const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
      dg.fillStyle = output ? '#7f68c9' : '#5c9bd4'
      const count = room ? 410 : 610
      for (let i = 0; i < count; i++) {
        const x = random()
        const alpha = Math.sin(x * Math.PI) ** 2
        const y = 0.46 + (random() + random() + random() - 1.5) * 0.34
        const size = 0.5 + Math.pow(random(), 6) * 1.25
        dg.globalAlpha = alpha * mix(0.18, 0.96, random())
        dg.beginPath()
        dg.arc(x * w, y * h, size / 2, 0, TAU)
        dg.fill()
      }
    }
  }
  c = { w, h, d, style, glow, frontGrad, backGrad, dustLayer }
  cacheMap.set(canvas, c)
  return c
}

function ribbon(g, w, h, time, amplitude, room, behind, gradient) {
  g.strokeStyle = gradient
  const count = room ? (behind ? 25 : 41) : (behind ? 49 : 68)
  const breath = Math.sin(time)
  const pitch = Math.cos(time * 0.71)
  const ampScale = room ? 0.94 + amplitude * 0.4 : 1 + amplitude * 0.13
  const driftScale = 0.022 + amplitude * (room ? 0.036 : 0.052)
  const y = (v) => h * (0.49 + v * ampScale)
  for (let i = 0; i <= count; i++) {
    const phase = i / count
    const t = phase * 0.55 + (1 - Math.cos(Math.PI * phase)) * 0.225
    const z = Math.sin(phase * Math.PI)
    const curl = Math.sin(phase * TAU + time * 0.37) * 0.032
    const drift = Math.sin(time * 1.5 + phase * 3.4) * driftScale
    const high = i === 0 || i === count
    g.globalAlpha =
      (room ? 1.05 : 0.94) * (high ? 0.78 : (behind ? 0.21 : 0.38) + 0.115 * Math.cos(i * 1.618))
    g.lineWidth = high ? (room ? 1.15 : 0.9) : 0.56
    g.beginPath()
    if (!behind) {
      const peak = 0.41 - 0.17 * t + curl * 0.38 + 0.026 * breath
      const crest = -0.285 + 0.285 * t - 0.1 * z + drift
      const low = 0.73 + 0.105 * t + curl * 0.4
      const tail = 0.175 - 0.36 * t + 0.07 * z - drift
      g.moveTo(0, y(0.092 + 0.05 * t))
      g.bezierCurveTo(0.16 * w, y(0.115 - 0.02 * t + drift), w * (peak - 0.115), y(crest), w * peak, y(crest))
      g.bezierCurveTo(w * (peak + 0.12), y(crest), w * (low - 0.17), y(tail + curl), w * low, y(tail))
      g.bezierCurveTo(w * (low + 0.06), y(tail), w * 0.94, y(-0.13 + 0.21 * t + drift), w, y(-0.14 + 0.22 * t))
    } else {
      const bend = 0.24 + 0.18 * t + 0.03 * pitch
      const highY = 0.17 - 0.11 * t + 0.08 * z - drift
      const apex = 0.695 + 0.06 * t + curl
      const crest = -0.32 + 0.38 * t - 0.06 * z + drift
      g.moveTo(0, y(-0.14 + 0.09 * t))
      g.bezierCurveTo(w * 0.2, y(-0.1 + 0.08 * t), w * (bend - 0.11), y(highY), w * bend, y(highY))
      g.bezierCurveTo(w * (bend + 0.123), y(highY), w * (apex - 0.1), y(crest), w * apex, y(crest))
      g.bezierCurveTo(w * (apex + 0.119), y(crest), w * 0.909, y(0.13 + drift), w, y(0.155 - 0.148 * t))
    }
    g.stroke()
  }
}

// Mirror the speech spectrum from low frequencies at center to highs at
// the edges. Each filament responds independently to its own frequency band.
function paintSpectrum(g, w, h, bands, style, speaking) {
  const compact = style === 'bars'
  const purple = style === 'output' || (compact && speaking)
  const center = h / 2
  const count = compact ? 9 : 2 * bands.length - 1
  const mid = (count - 1) / 2
  const step = w * (compact ? 1 : 0.88) / count
  const width = Math.min(compact ? 2.5 : 6, step * 0.43)
  const color = purple ? '#7850c0' : '#1677ae'
  const bright = purple ? '#c5a9fb' : '#8de4f4'
  const gradient = g.createLinearGradient(0, 0, 0, h)
  gradient.addColorStop(0.12, bright)
  gradient.addColorStop(0.5, color)
  gradient.addColorStop(0.88, bright)
  g.strokeStyle = color
  g.globalAlpha = 0.24
  g.lineWidth = 1
  g.beginPath()
  g.moveTo(0, center)
  g.lineTo(w, center)
  g.stroke()

  g.lineCap = 'round'
  for (let i = 0; i < count; i++) {
    const distance = Math.abs(i - mid) / mid
    const band = Math.round(distance * (bands.length - 1))
    const power = bands[band]
    if (power < 0.012) continue
    const x = w / 2 + (i - mid) * step
    const size = power * h * (0.87 - distance * 0.23)
    g.globalAlpha = 0.45 + power * 0.55
    g.strokeStyle = gradient
    g.lineWidth = width
    g.beginPath()
    g.moveTo(x, center - size / 2)
    g.lineTo(x, center + size / 2)
    g.stroke()
    if (!compact && size > 16) {
      g.globalAlpha = 0.52
      g.strokeStyle = '#ffffff'
      g.lineWidth = 1
      g.beginPath()
      g.moveTo(x - 0.4, center - size / 2 + 3)
      g.lineTo(x - 0.4, center + size / 2 - 3)
      g.stroke()
    }
  }
}

function paint(canvas, style, phase, energy, measuredW, measuredH, speaking, bands) {
  const w = measuredW || canvas.clientWidth,
    h = measuredH || canvas.clientHeight
  if (!w || !h) return
  const d = Math.min(2, Math.max(1, window.devicePixelRatio || 1))
  const width = Math.round(w * d),
    height = Math.round(h * d)
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
  }
  const g = canvas.getContext('2d')
  g.setTransform(d, 0, 0, d, 0, 0)
  g.clearRect(0, 0, w, h)
  g.save()
  if (bands) {
    paintSpectrum(g, w, h, bands, style, speaking)
    g.restore()
    return
  }
  const room = style !== 'ribbon'
  const cached = getCache(canvas, g, w, h, d, style)
  if (style === 'output') {
    g.translate(w, 0)
    g.scale(-1, 1)
  }
  g.globalCompositeOperation = 'source-over'
  g.scale(w, h)
  g.fillStyle = cached.glow
  g.fillRect(0, 0, 1, 1)
  g.scale(1 / w, 1 / h)
  if (cached.dustLayer) {
    g.globalAlpha = 0.84 + 0.16 * Math.sin(phase)
    g.drawImage(cached.dustLayer, 0, 0, w, h)
  }
  ribbon(g, w, h, phase, energy, room, true, cached.backGrad)
  ribbon(g, w, h, phase, energy, room, false, cached.frontGrad)
  g.restore()
}

export function soundField(canvas, style, read) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  const compact = style === 'bars'
  const spectrum = new Float32Array(SPEECH_BANDS)
  let queued = 0,
    cw = canvas.clientWidth,
    ch = canvas.clientHeight
  const schedule = () => {
    if (!queued) queued = requestAnimationFrame(frame)
  }
  function frame() {
    queued = 0
    if (document.hidden || !cw || !ch) {
      spectrum.fill(0)
      return
    }
    const { active, text, muted, bands } = read()
    if (active || compact) {
      let moving = false
      for (let i = 0; i < spectrum.length; i++) {
        const target = active && !muted ? Math.max(0, ((bands?.[i] || 0) - 16) / 239) : 0
        const previous = spectrum[i]
        const next = target > previous ? mix(previous, target, 0.58) : mix(previous, target, 0.29)
        spectrum[i] = muted || motion.matches ? target : next < 0.012 ? 0 : next
        if (Math.abs(spectrum[i] - target) > 0.012) moving = true
      }
      paint(canvas, style, 0, 0, cw, ch, text === 'Speaking', spectrum)
      if (!motion.matches && moving) schedule()
      return
    }
    spectrum.fill(0)
    paint(canvas, style, style === 'output' ? 1.2 : 0, 0, cw, ch, text === 'Speaking')
  }
  new ResizeObserver((entries) => {
    const box = entries[0]?.contentRect
    cw = box ? Math.round(box.width) : canvas.clientWidth
    ch = box ? Math.round(box.height) : canvas.clientHeight
    schedule()
  }).observe(canvas)
  motion.addEventListener('change', schedule)
  document.addEventListener('visibilitychange', schedule)
  schedule()
  return schedule
}
