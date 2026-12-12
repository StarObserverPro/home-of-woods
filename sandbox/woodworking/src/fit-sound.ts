// Short, local Web Audio cues. No audio callback modifies the draft.
export function sounds() {
  let ctx: AudioContext | undefined
  const voices = new Set<AudioScheduledSourceNode>()
  function stop() {
    voices.forEach((v) => {
      v.stop()
    })
    voices.clear()
  }
  function play(kind: 'tap' | 'test' | 'move' | 'cut') {
    if (!window.AudioContext) return
    const c = (ctx ??= new AudioContext())
    void c.resume().catch(() => {})
    stop()
    function pulse(when: number, freq: number, v: number, duration: number, noise = false) {
      const at = c.currentTime + when,
        amp = c.createGain(),
        filter = c.createBiquadFilter()
      filter.type = 'bandpass'
      filter.frequency.value = freq
      filter.Q.value = noise ? 0.6 : 1.8
      let source: AudioScheduledSourceNode
      if (noise) {
        const audio = c.createBuffer(1, Math.ceil(c.sampleRate * duration), c.sampleRate)
        const values = audio.getChannelData(0)
        for (let i = 0; i < values.length; i++) values[i] = Math.random() * 2 - 1
        const n = c.createBufferSource()
        n.buffer = audio
        source = n
      } else {
        const tone = c.createOscillator()
        tone.frequency.setValueAtTime(freq, at)
        tone.frequency.exponentialRampToValueAtTime(freq * 0.77, at + duration)
        source = tone
      }
      amp.gain.setValueAtTime(0.0001, at)
      amp.gain.linearRampToValueAtTime(v, at + (noise ? 0.018 : 0.002))
      amp.gain.exponentialRampToValueAtTime(0.0001, at + duration)
      source.connect(filter).connect(amp).connect(c.destination)
      voices.add(source)
      source.onended = () => {
        voices.delete(source)
        source.disconnect()
        filter.disconnect()
        amp.disconnect()
      }
      source.start(at)
      source.stop(at + duration)
    }
    function wood(when: number, freq: number) {
      pulse(when, freq, 0.22, 0.17)
      pulse(when, 2.48 * freq, 0.08, 0.1)
      pulse(when, 1580, 0.14, 0.07, true)
    }
    if (kind === 'cut') {
      for (let i = 0; i < 5; i++) pulse(i * 0.17, 1150 + (i % 2) * 850, 0.14, 0.32, true)
      wood(0.99, 215)
    }
    if (kind === 'test') {
      wood(0.25, 275)
      wood(0.72, 122)
    }
    if (kind === 'tap') {
      wood(0.39, 187)
      wood(0.94, 241)
    }
    if (kind === 'move') pulse(0, 420, 0.085, 0.075)
  }
  return {
    play,
    stop,
    dispose() {
      stop()
      void ctx?.close()
    },
  }
}
