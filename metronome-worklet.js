// Experimental B engine. No microphone input; timing and synthesis stay on the audio thread.
class PracticeMetronome extends AudioWorkletProcessor {
  constructor() {
    super(); this.running = false; this.beat = 0; this.clickStart = -Infinity;
    this.settings = { bpm: 80, count: 4, accent: 1, volume: 100, peakLevel: 0.65 };
    this.port.onmessage = ({ data }) => {
      if (data.type === 'stop') { this.running = false; this.clickStart = -Infinity; }
      if (data.type === 'configure' || data.type === 'start') {
        const previousBpm = this.settings.bpm;
        Object.assign(this.settings, data.settings);
        const bpm = this.settings.bpm;
        // Keep the remaining fraction of the beat, not a deadline at the old BPM.
        // The first 50 ms lead-in belongs to Start and is not part of a beat.
        if (data.type === 'configure' && this.running && Number.isFinite(this.clickStart)
          && previousBpm !== bpm && previousBpm > 0 && bpm > 0) {
          const remaining = Math.max(0, Math.min(1, (this.next - currentTime) * previousBpm / 60));
          this.next = currentTime + remaining * 60 / bpm;
        }
        if (Number.isInteger(data.settings?.accent) && data.settings.accentMask === undefined) {
          delete this.settings.accentMask; // Support previous single-accent callers.
        }
        if (data.resetBeat) this.beat = 0;
      }
      if (data.type === 'start') {
        this.running = true; this.beat = 0; this.next = currentTime + 0.05; this.clickStart = -Infinity;
      }
    };
  }
  process(inputs, outputs) {
    const channels = outputs[0];
    if (!channels?.length) return true;
    for (let i = 0; i < channels[0].length; i++) {
      const now = currentTime + i / sampleRate;
      if (this.running && now >= this.next) {
        // Do not replay missed beats after a suspended render context.
        const {accentMask,accent}=this.settings;
        const accented=Number.isInteger(accentMask)?Boolean(accentMask&(1<<this.beat)):this.beat+1===accent;
        this.clickStart = now; this.frequency = accented ? 1200 : 850;
        // Bound the platform peak and slider even if a malformed message arrives.
        const level = Number(this.settings.peakLevel);
        const peakLevel = Number.isFinite(level) ? Math.max(0, Math.min(0.85, level)) : 0.65;
        this.peak = Math.max(0, Math.min(100, Number(this.settings.volume) || 0)) / 100 * peakLevel;
        this.port.postMessage({ beat: this.beat + 1, count: this.settings.count, accented, at: now });
        this.beat = (this.beat + 1) % this.settings.count;
        this.next = now + 60 / this.settings.bpm;
      }
      const age = now - this.clickStart;
      let value = 0;
      if (this.running && this.peak > 0 && age >= 0 && age < 0.05) {
        const gain = age < 0.002 ? this.peak * age / 0.002 : age < 0.045 ? this.peak * Math.pow(0.001 / this.peak, (age - 0.002) / 0.043) : 0.001;
        value = Math.sin(2 * Math.PI * this.frequency * age) * gain;
      }
      for (const channel of channels) channel[i] = value;
    }
    return true;
  }
}
registerProcessor('practice-metronome', PracticeMetronome);
