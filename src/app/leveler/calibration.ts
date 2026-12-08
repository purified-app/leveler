import { Tilt, Vec3 } from './tilt';

/**
 * Time-based exponential low-pass filter for the up vector.
 *
 * Filtering the vector (instead of beta/gamma) avoids artefacts where the
 * Euler angles wrap around, and using the real elapsed time keeps the
 * smoothing identical regardless of the sensor's event rate (which varies
 * between 15 Hz and 120 Hz depending on device and power state).
 */
export class UpVectorFilter {
  /** Un-normalised running average; normalised only when read. */
  private state: Vec3 | null = null;
  private output: Vec3 | null = null;
  private lastTimestamp = 0;

  constructor(private readonly timeConstantMs: number) {}

  /** Latest filtered unit vector, or `null` before the first sample. */
  get value(): Vec3 | null {
    return this.output;
  }

  update(sample: Vec3, timestampMs: number): Vec3 {
    const previous = this.state;
    if (previous === null || this.timeConstantMs <= 0) {
      this.state = sample;
    } else {
      const elapsed = Math.max(0, timestampMs - this.lastTimestamp);
      const alpha = 1 - Math.exp(-elapsed / this.timeConstantMs);
      this.state = {
        x: previous.x + (sample.x - previous.x) * alpha,
        y: previous.y + (sample.y - previous.y) * alpha,
        z: previous.z + (sample.z - previous.z) * alpha,
      };
    }
    this.lastTimestamp = timestampMs;
    // Opposite samples can momentarily cancel out; keep the last direction.
    this.output = normalize(this.state) ?? this.output ?? sample;
    return this.output;
  }

  reset(): void {
    this.state = null;
    this.output = null;
  }
}

function normalize(v: Vec3): Vec3 | null {
  const length = Math.hypot(v.x, v.y, v.z);
  if (!Number.isFinite(length) || length === 0) {
    return null;
  }
  return { x: v.x / length, y: v.y / length, z: v.z / length };
}

/**
 * Averages tilt samples over a time window after an initial settle period, so
 * the vibration from tapping the "Calibrate" button does not end up in the
 * calibration offset.
 */
export class CalibrationSampler {
  private startedAt: number | null = null;
  private sumX = 0;
  private sumY = 0;
  private count = 0;

  constructor(
    private readonly settleMs: number,
    private readonly sampleMs: number,
  ) {}

  /**
   * Feeds one sample. Returns the averaged tilt once the window is complete,
   * otherwise `null`.
   */
  add(tilt: Tilt, timestampMs: number): Tilt | null {
    if (this.startedAt === null) {
      this.startedAt = timestampMs;
    }
    const elapsed = timestampMs - this.startedAt;
    if (elapsed < this.settleMs) {
      return null;
    }
    this.sumX += tilt.x;
    this.sumY += tilt.y;
    this.count++;
    if (elapsed < this.settleMs + this.sampleMs) {
      return null;
    }
    return { x: this.sumX / this.count, y: this.sumY / this.count };
  }
}

/**
 * Largest offset accepted as a calibration. Sensor bias is typically a
 * degree or two; anything much larger means the device was not lying on a
 * (nearly) flat surface, e.g. it was held upright.
 */
export const MAX_CALIBRATION_OFFSET_DEG = 20;

export function isValidCalibration(offset: Tilt): boolean {
  return isReasonableOffset(offset.x) && isReasonableOffset(offset.y);
}

/** Parses a persisted calibration, rejecting anything malformed or absurd. */
export function parseCalibration(raw: string | null): Tilt | null {
  if (!raw) {
    return null;
  }
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) {
      return null;
    }
    const { x, y } = value as Record<string, unknown>;
    if (!isReasonableOffset(x) || !isReasonableOffset(y)) {
      return null;
    }
    return { x, y };
  } catch {
    return null;
  }
}

export function serializeCalibration(offset: Tilt): string {
  return JSON.stringify({ x: offset.x, y: offset.y });
}

function isReasonableOffset(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Math.abs(value) <= MAX_CALIBRATION_OFFSET_DEG
  );
}

/**
 * Sensor bias from two readings taken on the same spot, the second after
 * turning the device 180° about the vertical axis.
 *
 * With a surface tilt `s` and a sensor bias `o`, the first reading is
 * `s + o` and the second `-s + o`, so their mean is the bias alone. Unlike a
 * single reading this does not require a perfectly level surface, which is
 * exactly what the user usually does not have yet.
 */
export function twoPointOffset(first: Tilt, second: Tilt): Tilt {
  return { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 };
}
