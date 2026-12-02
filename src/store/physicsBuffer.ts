/**
 * Rolling telemetry buffer for the oscilloscope.
 *
 * A fixed-size Float32Array ring keeps the newest samples without allocating
 * during the render loop. Nothing here knows about React or the DOM.
 */

export const TELEMETRY_CHANNELS = ['fuelTempC', 'thermalPowerW', 'coolantTempC', 'reactivity'] as const;

export type TelemetryChannel = (typeof TELEMETRY_CHANNELS)[number];

/** Number of samples kept per channel: three seconds at 60 frames per second. */
export const BUFFER_POINTS = 180;

export class TelemetryBuffer {
  private readonly data = new Float32Array(BUFFER_POINTS * TELEMETRY_CHANNELS.length);
  private head = 0;
  private count = 0;

  push(values: number[]): void {
    const base = this.head * TELEMETRY_CHANNELS.length;
    for (let channel = 0; channel < TELEMETRY_CHANNELS.length; channel += 1) {
      this.data[base + channel] = values[channel];
    }
    this.head = (this.head + 1) % BUFFER_POINTS;
    this.count = Math.min(this.count + 1, BUFFER_POINTS);
  }

  get length(): number {
    return this.count;
  }

  /** Newest value of one channel, or 0 while the buffer is empty. */
  latest(channel: TelemetryChannel): number {
    if (this.count === 0) return 0;
    const index = (this.head - 1 + BUFFER_POINTS) % BUFFER_POINTS;
    return this.data[index * TELEMETRY_CHANNELS.length + TELEMETRY_CHANNELS.indexOf(channel)];
  }

  /** Values of one channel from oldest to newest. */
  series(channel: TelemetryChannel): Float32Array {
    const channelIndex = TELEMETRY_CHANNELS.indexOf(channel);
    const out = new Float32Array(this.count);
    const start = (this.head - this.count + BUFFER_POINTS) % BUFFER_POINTS;
    for (let index = 0; index < this.count; index += 1) {
      const source = ((start + index) % BUFFER_POINTS) * TELEMETRY_CHANNELS.length + channelIndex;
      out[index] = this.data[source];
    }
    return out;
  }

  clear(): void {
    this.head = 0;
    this.count = 0;
  }
}
