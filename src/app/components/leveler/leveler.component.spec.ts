import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  OrientationSample,
  OrientationSensor,
  SensorStatus,
} from '../../leveler/orientation-sensor';
import {
  CALIBRATION_STORAGE_KEY,
  LevelerComponent,
} from './leveler.component';

class FakeSensor {
  readonly status = signal<SensorStatus>('starting');
  listener: ((sample: OrientationSample) => void) | null = null;
  requestPermission = vi.fn(async () => this.status.set('active'));
  disconnect = vi.fn();

  async connect(listener: (sample: OrientationSample) => void) {
    this.listener = listener;
  }

  emit(beta: number, gamma: number, timestamp: number) {
    this.status.set('active');
    this.listener?.({ beta, gamma, timestamp });
  }
}

describe('LevelerComponent', () => {
  let fixture: ComponentFixture<LevelerComponent>;
  let sensor: FakeSensor;
  let now: number;
  let frames: FrameRequestCallback[];

  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';
  const button = (label: string) =>
    Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('button'),
    ).find((b) => b.textContent?.trim() === label);

  /** Feeds a steady reading for `durationMs` and renders the result. */
  async function hold(beta: number, gamma: number, durationMs = 100) {
    for (let t = 0; t <= durationMs; t += 20) {
      sensor.emit(beta, gamma, now);
      now += 20;
    }
    for (const frame of frames.splice(0)) {
      frame(now);
    }
    await fixture.whenStable();
  }

  beforeEach(async () => {
    frames = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      frames.push(cb);
      return frames.length;
    });
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    // jsdom has no canvas implementation; drawing is covered by renderer.spec.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    localStorage.clear();
    now = 0;
    sensor = new FakeSensor();

    await TestBed.configureTestingModule({
      imports: [LevelerComponent],
      providers: [{ provide: OrientationSensor, useValue: sensor }],
    }).compileComponents();

    fixture = TestBed.createComponent(LevelerComponent);
    await fixture.whenStable();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('shows the tilt of each axis in degrees and mm/m', async () => {
    await hold(-1, 2, 1000);

    expect(text()).toContain('2.0°');
    expect(text()).toContain('-1.0°');
    expect(text()).toContain('34.9 mm/m');
    expect(text()).toContain('Not level');
  });

  it('reports level within the tolerance', async () => {
    await hold(0.1, -0.2, 1000);
    expect(text()).toMatch(/\bLevel\b/);
    expect(text()).not.toContain('Not level');
  });

  it('offers a permission button when the browser needs a gesture', async () => {
    sensor.status.set('needs-permission');
    await fixture.whenStable();

    button('Enable motion sensor')!.click();
    expect(sensor.requestPermission).toHaveBeenCalled();
  });

  it('calibrates in two steps and cancels the surface tilt', async () => {
    const bias = { beta: 0.6, gamma: -0.4 };
    const surface = { beta: 1.5, gamma: 1 };
    await hold(surface.beta + bias.beta, surface.gamma + bias.gamma, 500);

    button('Calibrate')!.click();
    await hold(surface.beta + bias.beta, surface.gamma + bias.gamma, 2000);
    expect(text()).toContain('Turn the device 180°');

    button('Continue')!.click();
    // Turned 180°: the surface tilt flips sign, the sensor bias does not.
    await hold(-surface.beta + bias.beta, -surface.gamma + bias.gamma, 2000);

    expect(text()).toContain('Calibration saved.');
    // The reading now shows the true surface tilt (turned 180°).
    expect(text()).toContain('-1.0°');
    expect(text()).toContain('-1.5°');

    const stored = JSON.parse(localStorage.getItem(CALIBRATION_STORAGE_KEY)!);
    expect(stored.x).toBeCloseTo(bias.gamma, 1);
    expect(stored.y).toBeCloseTo(bias.beta, 1);
  });

  it('rejects a calibration taken while the device is held upright', async () => {
    await hold(80, 0, 500);
    button('Calibrate')!.click();
    await hold(80, 0, 2000);
    button('Continue')!.click();
    await hold(80, 0, 2000);

    expect(text()).toContain('Calibration failed');
    expect(localStorage.getItem(CALIBRATION_STORAGE_KEY)).toBeNull();
  });

  it('restores and resets a stored calibration', async () => {
    fixture.destroy();
    localStorage.setItem(CALIBRATION_STORAGE_KEY, '{"x":1,"y":0}');
    fixture = TestBed.createComponent(LevelerComponent);
    await fixture.whenStable();

    await hold(0, 1, 1000);
    expect(text()).toMatch(/\bLevel\b/);

    button('Reset calibration')!.click();
    await fixture.whenStable();
    expect(localStorage.getItem(CALIBRATION_STORAGE_KEY)).toBeNull();
    expect(text()).toContain('1.0°');
  });
});
