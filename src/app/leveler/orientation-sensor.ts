import { DOCUMENT, Injectable, inject, signal } from '@angular/core';

export type SensorStatus =
  /** Listening, but no usable reading has arrived yet. */
  | 'starting'
  /** The browser (iOS Safari) requires a user gesture to grant access. */
  | 'needs-permission'
  /** The user declined motion access. */
  | 'denied'
  /** No DeviceOrientation support or no sensor delivering data. */
  | 'unavailable'
  | 'active';

export interface OrientationSample {
  readonly beta: number;
  readonly gamma: number;
  /** Milliseconds, from `performance.now()`. */
  readonly timestamp: number;
}

type PermissionState = 'granted' | 'denied' | 'default';

interface DeviceOrientationEventWithPermission {
  requestPermission?: () => Promise<PermissionState>;
}

/** How long to wait for a first reading before declaring the sensor missing. */
export const SENSOR_TIMEOUT_MS = 3000;

/**
 * Wraps the DeviceOrientation API: permission handling (iOS), detection of
 * missing sensors (desktop browsers fire a single event with null values or
 * nothing at all) and delivery of valid samples.
 */
@Injectable({ providedIn: 'root' })
export class OrientationSensor {
  private readonly window = inject(DOCUMENT).defaultView;
  private readonly statusSignal = signal<SensorStatus>('starting');
  readonly status = this.statusSignal.asReadonly();

  private listener: ((sample: OrientationSample) => void) | null = null;
  private listening = false;
  private timeoutId: ReturnType<typeof setTimeout> | undefined;

  private readonly handleEvent = (event: DeviceOrientationEvent) => {
    const { beta, gamma } = event;
    if (
      beta === null ||
      gamma === null ||
      !Number.isFinite(beta) ||
      !Number.isFinite(gamma)
    ) {
      return;
    }
    if (this.statusSignal() !== 'active') {
      clearTimeout(this.timeoutId);
      this.statusSignal.set('active');
    }
    this.listener?.({ beta, gamma, timestamp: performance.now() });
  };

  /**
   * Starts delivering samples to `listener`. On browsers that require an
   * explicit permission, access is attempted silently (it succeeds when it was
   * granted earlier in the session); otherwise the status becomes
   * `needs-permission` and {@link requestPermission} must be called from a
   * user gesture.
   */
  async connect(listener: (sample: OrientationSample) => void): Promise<void> {
    this.listener = listener;
    const api = this.api();
    if (!api) {
      this.statusSignal.set('unavailable');
      return;
    }
    if (typeof api.requestPermission !== 'function') {
      this.listen();
      return;
    }
    try {
      const state = await api.requestPermission();
      if (state === 'granted') {
        this.listen();
      } else {
        this.statusSignal.set(state === 'denied' ? 'denied' : 'needs-permission');
      }
    } catch {
      // Safari rejects when not called from a user gesture.
      this.statusSignal.set('needs-permission');
    }
  }

  /** Must be called from a user gesture (click/tap handler). */
  async requestPermission(): Promise<void> {
    const request = this.api()?.requestPermission;
    if (typeof request !== 'function') {
      this.listen();
      return;
    }
    try {
      const state = await request.call(this.api());
      if (state === 'granted') {
        this.listen();
      } else {
        this.statusSignal.set('denied');
      }
    } catch {
      this.statusSignal.set('denied');
    }
  }

  disconnect(): void {
    clearTimeout(this.timeoutId);
    this.window?.removeEventListener('deviceorientation', this.handleEvent);
    this.listening = false;
    this.listener = null;
  }

  private listen(): void {
    if (this.listening || !this.window) {
      return;
    }
    this.listening = true;
    this.statusSignal.set('starting');
    this.window.addEventListener('deviceorientation', this.handleEvent);
    this.timeoutId = setTimeout(() => {
      if (this.statusSignal() === 'starting') {
        this.statusSignal.set('unavailable');
      }
    }, SENSOR_TIMEOUT_MS);
  }

  private api(): DeviceOrientationEventWithPermission | null {
    const win = this.window as
      | (Window & { DeviceOrientationEvent?: DeviceOrientationEventWithPermission })
      | null;
    return win?.DeviceOrientationEvent ?? null;
  }
}
