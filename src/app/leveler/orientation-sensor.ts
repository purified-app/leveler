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
   * Starts delivering samples to `listener`.
   *
   * The event listener is always attached, so any browser that delivers data
   * becomes `active` regardless of what its permission API claims. On
   * browsers with a permission API (iOS Safari, recent Chrome) access is first
   * attempted silently, which succeeds when it was granted before; otherwise
   * the status becomes `needs-permission` and {@link requestPermission} must
   * be called from a user gesture. Only that explicit request can result in
   * `denied`, because a silent request is rejected for lack of a gesture.
   */
  async connect(listener: (sample: OrientationSample) => void): Promise<void> {
    this.listener = listener;
    const api = this.api();
    if (!api || !this.window) {
      this.statusSignal.set('unavailable');
      return;
    }
    this.window.addEventListener('deviceorientation', this.handleEvent);
    if (typeof api.requestPermission !== 'function') {
      this.waitForData();
      return;
    }
    let state: PermissionState | 'error';
    try {
      state = await api.requestPermission();
    } catch {
      state = 'error';
    }
    if (state === 'granted') {
      this.waitForData();
    } else {
      this.setUnlessActive('needs-permission');
    }
  }

  /** Must be called from a user gesture (click/tap handler). */
  async requestPermission(): Promise<void> {
    const api = this.api();
    let state: PermissionState | 'error' = 'granted';
    if (typeof api?.requestPermission === 'function') {
      try {
        state = await api.requestPermission();
      } catch {
        state = 'error';
      }
    }
    if (state === 'granted') {
      this.waitForData();
    } else {
      this.setUnlessActive('denied');
    }
  }

  disconnect(): void {
    clearTimeout(this.timeoutId);
    this.window?.removeEventListener('deviceorientation', this.handleEvent);
    this.listener = null;
  }

  /** Reports a missing sensor if no data arrives within the timeout. */
  private waitForData(): void {
    if (!this.setUnlessActive('starting')) {
      return;
    }
    clearTimeout(this.timeoutId);
    this.timeoutId = setTimeout(
      () => this.setUnlessActive('unavailable'),
      SENSOR_TIMEOUT_MS,
    );
  }

  /** Data beats any permission or timeout verdict. */
  private setUnlessActive(status: SensorStatus): boolean {
    if (this.statusSignal() === 'active') {
      return false;
    }
    this.statusSignal.set(status);
    return true;
  }

  private api(): DeviceOrientationEventWithPermission | null {
    const win = this.window as
      | (Window & { DeviceOrientationEvent?: DeviceOrientationEventWithPermission })
      | null;
    return win?.DeviceOrientationEvent ?? null;
  }
}
