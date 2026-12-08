import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import {
  CalibrationSampler,
  UpVectorFilter,
  isValidCalibration,
  parseCalibration,
  serializeCalibration,
  twoPointOffset,
} from '../../leveler/calibration';
import {
  OrientationSample,
  OrientationSensor,
} from '../../leveler/orientation-sensor';
import {
  DEFAULT_LAYOUT,
  REFERENCE_SIZE,
  drawBubbles,
  drawStaticLayer,
} from '../../leveler/renderer';
import {
  Tilt,
  ZERO_TILT,
  axisTiltFromUpVector,
  deviceTiltToScreen,
  formatAngle,
  formatSlope,
  subtractTilt,
  tiltMagnitude,
  upVectorFromOrientation,
} from '../../leveler/tilt';

export const CALIBRATION_STORAGE_KEY = 'leveler.calibration';

/** Smoothing time constant; short enough to feel instant, long enough to calm jitter. */
const FILTER_TIME_CONSTANT_MS = 120;
/** Ignore the vibration from tapping the button, then average this long. */
const CALIBRATION_SETTLE_MS = 400;
const CALIBRATION_SAMPLE_MS = 1200;

type CalibrationStep =
  | { readonly kind: 'idle' }
  | { readonly kind: 'measuring'; readonly first: Tilt | null }
  | { readonly kind: 'await-turn'; readonly first: Tilt };

type CalibrationResult = 'saved' | 'rejected' | 'reset' | null;

@Component({
  selector: 'app-leveler',
  templateUrl: './leveler.component.html',
  styleUrl: './leveler.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LevelerComponent {
  private readonly sensor = inject(OrientationSensor);
  private readonly document = inject(DOCUMENT);
  private readonly window = this.document.defaultView;

  private readonly canvasRef =
    viewChild.required<ElementRef<HTMLCanvasElement>>('levelCanvas');

  protected readonly layout = DEFAULT_LAYOUT;
  protected readonly status = this.sensor.status;

  /** Calibrated tilt in the screen frame, updated once per animation frame. */
  protected readonly tilt = signal<Tilt>(ZERO_TILT);
  private readonly offset = signal<Tilt>(ZERO_TILT);
  protected readonly calibration = signal<CalibrationStep>({ kind: 'idle' });
  protected readonly calibrationResult = signal<CalibrationResult>(null);

  protected readonly isCalibrated = computed(
    () => this.offset().x !== 0 || this.offset().y !== 0,
  );
  protected readonly isLevel = computed(
    () => tiltMagnitude(this.tilt()) <= this.layout.toleranceDeg,
  );
  protected readonly xAngle = computed(() => formatAngle(this.tilt().x));
  protected readonly yAngle = computed(() => formatAngle(this.tilt().y));
  protected readonly xSlope = computed(() => formatSlope(this.tilt().x));
  protected readonly ySlope = computed(() => formatSlope(this.tilt().y));
  protected readonly xLevel = computed(
    () => Math.abs(this.tilt().x) <= this.layout.toleranceDeg,
  );
  protected readonly yLevel = computed(
    () => Math.abs(this.tilt().y) <= this.layout.toleranceDeg,
  );

  private readonly filter = new UpVectorFilter(FILTER_TIME_CONSTANT_MS);
  private sampler: CalibrationSampler | null = null;
  /** Latest uncalibrated tilt in the device frame. */
  private deviceTilt: Tilt = ZERO_TILT;

  private ctx: CanvasRenderingContext2D | null = null;
  private staticLayer: HTMLCanvasElement | null = null;
  private pixelScale = 1;
  private frameRequest: number | null = null;
  private wakeLock: WakeLockSentinel | null = null;
  private wakeLockBlocked = false;
  private destroyed = false;

  constructor() {
    this.offset.set(this.loadCalibration());

    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const canvas = this.canvasRef().nativeElement;
      this.ctx = canvas.getContext('2d');
      const resizeObserver = new ResizeObserver(() => this.resize());
      resizeObserver.observe(canvas);
      this.resize();

      void this.sensor.connect((sample) => this.onSample(sample));

      const onVisibility = () => {
        this.wakeLockBlocked = false;
        void this.updateWakeLock();
      };
      this.document.addEventListener('visibilitychange', onVisibility);

      destroyRef.onDestroy(() => {
        this.destroyed = true;
        resizeObserver.disconnect();
        this.sensor.disconnect();
        this.document.removeEventListener('visibilitychange', onVisibility);
        if (this.frameRequest !== null) {
          cancelAnimationFrame(this.frameRequest);
        }
        void this.wakeLock?.release().catch(() => undefined);
        this.wakeLock = null;
      });
    });
  }

  protected async enableSensor(): Promise<void> {
    await this.sensor.requestPermission();
  }

  /** Starts (or continues) the two-step calibration. */
  protected calibrate(): void {
    const step = this.calibration();
    if (step.kind === 'measuring') {
      return;
    }
    this.calibrationResult.set(null);
    this.sampler = new CalibrationSampler(
      CALIBRATION_SETTLE_MS,
      CALIBRATION_SAMPLE_MS,
    );
    this.calibration.set({
      kind: 'measuring',
      first: step.kind === 'await-turn' ? step.first : null,
    });
  }

  protected cancelCalibration(): void {
    this.sampler = null;
    this.calibration.set({ kind: 'idle' });
  }

  protected resetCalibration(): void {
    this.cancelCalibration();
    this.offset.set(ZERO_TILT);
    this.storeCalibration(null);
    this.calibrationResult.set('reset');
    this.publish();
  }

  private onSample(sample: OrientationSample): void {
    const up = this.filter.update(
      upVectorFromOrientation(sample.beta, sample.gamma),
      sample.timestamp,
    );
    this.deviceTilt = axisTiltFromUpVector(up);

    if (this.sampler) {
      const average = this.sampler.add(this.deviceTilt, sample.timestamp);
      if (average) {
        this.finishMeasurement(average);
      }
    }

    if (this.frameRequest === null) {
      this.frameRequest = requestAnimationFrame(() => {
        this.frameRequest = null;
        this.publish();
      });
    }
    if (this.wakeLock === null) {
      void this.updateWakeLock();
    }
  }

  private finishMeasurement(average: Tilt): void {
    this.sampler = null;
    const step = this.calibration();
    if (step.kind !== 'measuring') {
      return;
    }
    if (step.first === null) {
      this.calibration.set({ kind: 'await-turn', first: average });
      return;
    }
    this.calibration.set({ kind: 'idle' });
    const offset = twoPointOffset(step.first, average);
    if (!isValidCalibration(offset)) {
      this.calibrationResult.set('rejected');
      return;
    }
    this.offset.set(offset);
    this.storeCalibration(offset);
    this.calibrationResult.set('saved');
  }

  /** Pushes the latest reading to the template and the canvas. */
  private publish(): void {
    const calibrated = subtractTilt(this.deviceTilt, this.offset());
    const tilt = deviceTiltToScreen(calibrated, this.screenAngle());
    this.tilt.set(tilt);
    this.draw(tilt);
  }

  private resize(): void {
    const canvas = this.canvasRef().nativeElement;
    const cssSize = canvas.clientWidth;
    if (!this.ctx || cssSize === 0) {
      return;
    }
    // Render at device resolution; the old canvas was blurry on HiDPI screens.
    const dpr = this.window?.devicePixelRatio ?? 1;
    const pixels = Math.round(cssSize * dpr);
    canvas.width = pixels;
    canvas.height = pixels;
    this.pixelScale = pixels / REFERENCE_SIZE;

    const layer = this.document.createElement('canvas');
    layer.width = pixels;
    layer.height = pixels;
    const layerCtx = layer.getContext('2d');
    if (layerCtx) {
      layerCtx.setTransform(this.pixelScale, 0, 0, this.pixelScale, 0, 0);
      drawStaticLayer(layerCtx, this.layout);
      this.staticLayer = layer;
    }
    this.draw(this.tilt());
  }

  private draw(tilt: Tilt): void {
    const ctx = this.ctx;
    if (!ctx || !this.staticLayer) {
      return;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.staticLayer, 0, 0);
    ctx.setTransform(this.pixelScale, 0, 0, this.pixelScale, 0, 0);
    drawBubbles(ctx, this.layout, tilt);
  }

  private screenAngle(): number {
    const win = this.window as (Window & { orientation?: number }) | null;
    return win?.screen?.orientation?.angle ?? win?.orientation ?? 0;
  }

  /** Keeps the screen on while measuring; re-acquired when the tab returns. */
  private async updateWakeLock(): Promise<void> {
    const navigator = this.window?.navigator;
    if (
      !navigator ||
      !('wakeLock' in navigator) ||
      this.wakeLock ||
      this.wakeLockBlocked ||
      this.destroyed ||
      this.document.visibilityState !== 'visible' ||
      this.status() !== 'active'
    ) {
      return;
    }
    // Block further attempts until this one settles (samples arrive at 60 Hz).
    this.wakeLockBlocked = true;
    try {
      const sentinel = await navigator.wakeLock.request('screen');
      if (this.destroyed) {
        await sentinel.release();
        return;
      }
      this.wakeLock = sentinel;
      sentinel.addEventListener('release', () => {
        this.wakeLock = null;
      });
      this.wakeLockBlocked = false;
    } catch {
      // Not allowed (e.g. battery saver). Stay blocked until the page is
      // hidden and shown again.
    }
  }

  private loadCalibration(): Tilt {
    try {
      return (
        parseCalibration(
          this.window?.localStorage.getItem(CALIBRATION_STORAGE_KEY) ?? null,
        ) ?? ZERO_TILT
      );
    } catch {
      return ZERO_TILT;
    }
  }

  private storeCalibration(offset: Tilt | null): void {
    try {
      if (offset) {
        this.window?.localStorage.setItem(
          CALIBRATION_STORAGE_KEY,
          serializeCalibration(offset),
        );
      } else {
        this.window?.localStorage.removeItem(CALIBRATION_STORAGE_KEY);
      }
    } catch {
      // Storage can be unavailable (private mode); calibration still applies
      // for this session.
    }
  }

  /** Text alternative for the canvas. */
  protected readonly canvasLabel = computed(
    () =>
      `Bubble level. Left–right ${this.xAngle()} degrees, ` +
      `top–bottom ${this.yAngle()} degrees. ` +
      (this.isLevel() ? 'Level.' : 'Not level.'),
  );
}
