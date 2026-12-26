// WebCodecs' Opus encoder counts samples from the first input timestamp.
// It doesn't advance its clock while a capture device is interrupted or
// frames are dropped under pressure. Give it a continuous 48 kHz timeline
// and map each emitted packet back to its capture time, in microseconds.
// A change must never shift a packet already waiting in the encoder.
export class CastAudioClock {
  private frames = 0
  private offset?: number
  private marks: { start: number; shift: number }[] = []

  input(frames: number, captured: number, now: number) {
    // Capture timestamps may start in a different time domain or reset
    // after a device change. Use the same monotonic clock as live video.
    if (this.offset === undefined || Math.abs(now - this.offset - captured) > 180000)
      this.offset = now - captured
    const start = Math.round((this.frames * 1000) / 48)
    this.frames += frames
    const shift = Math.round(this.offset + captured - start)
    const previous = this.marks.at(-1)
    // Keep a stable RTP cadence through sub-frame timestamp jitter.
    if (!previous || Math.abs(shift - previous.shift) > 5000) {
      this.marks.push({ start, shift })
      // Also bound the mapping if the codec stops producing output.
      if (this.marks.length > 128) this.marks.shift()
    }
    return start
  }

  output(timestamp: number) {
    while (this.marks.length > 1 && this.marks[1].start <= timestamp) this.marks.shift()
    const first = this.marks[0]
    if (first && timestamp >= first.start) return timestamp + first.shift
    return undefined
  }
}
