// A compact, logarithmic spectrum for the two speech visualizers.
export const SPEECH_BANDS = 20

export function speechSpectrum(analyser, sampleRate) {
  const bins = new Uint8Array(analyser.frequencyBinCount)
  const bands = new Uint8Array(SPEECH_BANDS)
  const binHz = sampleRate / analyser.fftSize
  const edges = Array.from({ length: SPEECH_BANDS + 1 }, (_, i) =>
    Math.min(bins.length - 1, Math.max(1, Math.round(85 * (4200 / 85) ** (i / SPEECH_BANDS) / binHz))),
  )
  return () => {
    analyser.getByteFrequencyData(bins)
    for (let i = 0; i < bands.length; i++) {
      let peak = 0
      for (let j = edges[i]; j < Math.max(edges[i] + 1, edges[i + 1]); j++) {
        peak = Math.max(peak, bins[j])
      }
      bands[i] = peak
    }
    return bands
  }
}

export function speechAnalyser(context) {
  const node = context.createAnalyser()
  node.fftSize = 2048
  node.minDecibels = -72
  node.maxDecibels = -21
  node.smoothingTimeConstant = 0.42
  return { node, read: speechSpectrum(node, context.sampleRate) }
}
