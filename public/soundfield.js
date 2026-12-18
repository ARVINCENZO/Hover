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

// Neon Jarvis-style bars, scaled for the floating talk control.
function paintVoiceBars(g, w, h, phase, level, speaking, muted) {
  const count = w > 140 ? 31 : 9
  const step = w / count
  g.strokeStyle = muted ? '#758396' : speaking ? '#6450bc' : '#1675be'
  g.lineWidth = Math.min(w > 140 ? 5.5 : 2.1, step * 0.55)
  g.lineCap = 'round'
  g.beginPath()
  for (let i = 0; i < count; i++) {
    const center = 1 - Math.abs(2 * i / (count - 1) - 1)
    const spread = 0.4 + 0.6 * center
    const modulation = 0.53 + 0.47 * Math.abs(Math.sin(phase * 3 + i * 1.06))
    const size = muted ? 1 : 2 + spread * (2 + level * modulation * (h - 5))
    const x = (i + 0.5) * step
    g.moveTo(x, (h - size) / 2)
    g.lineTo(x, (h + size) / 2)
  }
  g.stroke()
}

// Each pair of points is the same measured level, mirrored around the
// newest sample in the center. Silent input collapses to a single line.
function paintEnvelope(g, w, h, history, cached) {
  const center = h / 2
  const last = history.length - 1
  const step = w / (last * 2)
  if (!history.some(level => level > 0)) {
    g.globalAlpha = 0.72
    g.strokeStyle = cached.frontGrad
    g.lineWidth = 1.5
    g.beginPath()
    g.moveTo(0, center)
    g.lineTo(w, center)
    g.stroke()
    return
  }
  const centerX = w / 2
  // Smooth adjoining meter readings into strands. Each strand uses a
  // slightly different horizontal spread, all sharing the same peaks.
  for (let strand = -12; strand <= 12; strand++) {
    const fraction = strand / 12
    const edge = Math.abs(strand) === 12
    const height = h * 0.45 * fraction
    const spread = step * (1 + 0.4 * (1 - Math.abs(fraction)))
    g.lineWidth = edge ? 1.7 : 1
    g.globalAlpha = edge ? 0.98 : 0.58
    g.strokeStyle = strand < 0 ? cached.backGrad : cached.frontGrad
    g.beginPath()
    g.moveTo(0, center)
    let previousY = center
    for (let i = -last; i <= last; i++) {
      const age = Math.abs(i)
      const x = centerX + i * spread
      const y = center + height * history[age] * (1 - age / last)
      g.quadraticCurveTo(x - spread, previousY, x - spread / 2, (previousY + y) / 2)
      previousY = y
    }
    g.lineTo(w, center)
    g.stroke()
  }
}

function paint(canvas, style, phase, energy, measuredW, measuredH, speaking, muted, history) {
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
  if (style === 'bars') {
    paintVoiceBars(g, w, h, phase, energy, speaking, muted)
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
  if (history) {
    paintEnvelope(g, w, h, history, cached)
    g.restore()
    return
  }
  ribbon(g, w, h, phase, energy, room, true, cached.backGrad)
  ribbon(g, w, h, phase, energy, room, false, cached.frontGrad)
  g.restore()
}

export function soundField(canvas, style, read) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  const channel = style === 'input' || style === 'output'
  const history = channel ? new Float32Array(16) : null
  let queued = 0,
    last = 0,
    power = 0,
    cw = canvas.clientWidth,
    ch = canvas.clientHeight
  const schedule = () => {
    if (!queued) queued = requestAnimationFrame(frame)
  }
  function frame(time) {
    queued = 0
    if (document.hidden || !cw || !ch) {
      history?.fill(0)
      return
    }
    const { active, level, text, muted } = read()
    if (channel && active) {
      if (muted || time - last > 250) history.fill(0)
      if (time - last < 35 && !muted) {
        schedule()
        return
      }
      last = time
      // Compress speech peaks while keeping the room noise floor still.
      const sample = muted || !Number.isFinite(level) ? 0 : Math.min(1, level)
      const strength = Math.sqrt(Math.max(0, sample - 0.012))
      if (motion.matches) history.fill(strength)
      else {
        history.copyWithin(1, 0, history.length - 1)
        history[0] = strength
      }
      paint(canvas, style, 0, 0, cw, ch, false, muted, history)
      if (!motion.matches && history.some(value => value > 0)) schedule()
      return
    }
    history?.fill(0)
    if (active && !muted && !motion.matches) {
      schedule()
      if (time - last < 40) return
      last = time
      const input = Math.min(1, Math.max(0, Number.isFinite(level) ? level : 0))
      power = mix(power, input, input > power ? 0.58 : 0.26)
      paint(canvas, style, time * 0.0022, power, cw, ch, text === 'Speaking', muted)
    } else {
      power = 0
      paint(canvas, style, style === 'output' ? 1.2 : 0, 0, cw, ch, text === 'Speaking', muted)
    }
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
