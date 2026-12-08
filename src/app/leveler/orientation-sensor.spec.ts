import { DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  OrientationSample,
  OrientationSensor,
  SENSOR_TIMEOUT_MS,
} from './orientation-sensor';

type Permission = 'granted' | 'denied' | 'default';

/** Minimal window stand-in with a controllable DeviceOrientationEvent API. */
function fakeWindow(options: {
  api?: boolean;
  requestPermission?: () => Promise<Permission>;
}) {
  const target = new EventTarget();
  const win = {
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    DeviceOrientationEvent:
      options.api === false
        ? undefined
        : { requestPermission: options.requestPermission },
  };
  const emit = (beta: number | null, gamma: number | null) => {
    const event = new Event('deviceorientation');
    Object.assign(event, { beta, gamma });
    target.dispatchEvent(event);
  };
  return { win, emit };
}

function createSensor(win: object): OrientationSensor {
  TestBed.configureTestingModule({
    providers: [{ provide: DOCUMENT, useValue: { defaultView: win } }],
  });
  return TestBed.inject(OrientationSensor);
}

describe('OrientationSensor', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('listens immediately when no permission is required', async () => {
    const { win, emit } = fakeWindow({});
    const sensor = createSensor(win);
    const samples: OrientationSample[] = [];

    await sensor.connect((s) => samples.push(s));
    expect(sensor.status()).toBe('starting');

    emit(1, 2);
    expect(sensor.status()).toBe('active');
    expect(samples).toHaveLength(1);
    expect(samples[0]).toMatchObject({ beta: 1, gamma: 2 });
  });

  it('ignores events without data and reports a missing sensor', async () => {
    const { win, emit } = fakeWindow({});
    const sensor = createSensor(win);
    const listener = vi.fn();

    await sensor.connect(listener);
    emit(null, null);
    vi.advanceTimersByTime(SENSOR_TIMEOUT_MS);

    expect(listener).not.toHaveBeenCalled();
    expect(sensor.status()).toBe('unavailable');
  });

  it('reports unavailable when the API does not exist', async () => {
    const { win } = fakeWindow({ api: false });
    const sensor = createSensor(win);
    await sensor.connect(() => undefined);
    expect(sensor.status()).toBe('unavailable');
  });

  it('asks for a user gesture when Safari rejects the silent request', async () => {
    const requestPermission = vi
      .fn<() => Promise<Permission>>()
      .mockRejectedValueOnce(new Error('NotAllowedError'))
      .mockResolvedValueOnce('granted');
    const { win, emit } = fakeWindow({ requestPermission });
    const sensor = createSensor(win);
    const listener = vi.fn();

    await sensor.connect(listener);
    expect(sensor.status()).toBe('needs-permission');

    await sensor.requestPermission();
    emit(0, 0);
    expect(sensor.status()).toBe('active');
    expect(listener).toHaveBeenCalledOnce();
  });

  it('only reports denied after an explicit request', async () => {
    const { win } = fakeWindow({
      requestPermission: () => Promise.resolve('denied'),
    });
    const sensor = createSensor(win);

    await sensor.connect(() => undefined);
    expect(sensor.status()).toBe('needs-permission');

    await sensor.requestPermission();
    expect(sensor.status()).toBe('denied');
  });

  it('becomes active when data arrives despite a failed silent request', async () => {
    const { win, emit } = fakeWindow({
      requestPermission: () => Promise.reject(new Error('NotAllowedError')),
    });
    const sensor = createSensor(win);
    const listener = vi.fn();

    await sensor.connect(listener);
    emit(0, 0);

    expect(sensor.status()).toBe('active');
    expect(listener).toHaveBeenCalledOnce();
  });

  it('stops delivering samples after disconnect', async () => {
    const { win, emit } = fakeWindow({});
    const sensor = createSensor(win);
    const listener = vi.fn();

    await sensor.connect(listener);
    sensor.disconnect();
    emit(1, 1);

    expect(listener).not.toHaveBeenCalled();
  });
});
