import {
  CalibrationSampler,
  MAX_CALIBRATION_OFFSET_DEG,
  UpVectorFilter,
  isValidCalibration,
  parseCalibration,
  serializeCalibration,
  twoPointOffset,
} from './calibration';

describe('UpVectorFilter', () => {
  it('returns the first sample unchanged (normalised)', () => {
    const filter = new UpVectorFilter(100);
    expect(filter.update({ x: 0, y: 0, z: 2 }, 0)).toEqual({ x: 0, y: 0, z: 1 });
  });

  it('converges towards a new value based on elapsed time, not event count', () => {
    const fast = new UpVectorFilter(100);
    const slow = new UpVectorFilter(100);
    const flat = { x: 0, y: 0, z: 1 };
    const tilted = { x: 0, y: 1, z: 0 };
    fast.update(flat, 0);
    slow.update(flat, 0);

    // 10 events at 100 Hz vs. 1 event after the same 100 ms.
    for (let t = 10; t <= 100; t += 10) {
      fast.update(tilted, t);
    }
    slow.update(tilted, 100);

    expect(fast.value!.y).toBeCloseTo(slow.value!.y, 6);
  });

  it('keeps the vector at unit length', () => {
    const filter = new UpVectorFilter(50);
    filter.update({ x: 0, y: 0, z: 1 }, 0);
    const { x, y, z } = filter.update({ x: 1, y: 0, z: 0 }, 30);
    expect(Math.hypot(x, y, z)).toBeCloseTo(1, 12);
  });

  it('can be reset', () => {
    const filter = new UpVectorFilter(100);
    filter.update({ x: 0, y: 0, z: 1 }, 0);
    filter.reset();
    expect(filter.value).toBeNull();
    expect(filter.update({ x: 1, y: 0, z: 0 }, 5)).toEqual({ x: 1, y: 0, z: 0 });
  });
});

describe('CalibrationSampler', () => {
  it('ignores samples during the settle period and averages the rest', () => {
    const sampler = new CalibrationSampler(300, 500);
    expect(sampler.add({ x: 10, y: 10 }, 1000)).toBeNull(); // tap vibration
    expect(sampler.add({ x: 10, y: 10 }, 1200)).toBeNull();
    expect(sampler.add({ x: 1, y: 2 }, 1300)).toBeNull();
    expect(sampler.add({ x: 3, y: 4 }, 1600)).toBeNull();
    expect(sampler.add({ x: 2, y: 3 }, 1800)).toEqual({ x: 2, y: 3 });
  });
});

describe('calibration persistence', () => {
  it('round-trips a valid offset', () => {
    const offset = { x: 1.25, y: -0.5 };
    expect(parseCalibration(serializeCalibration(offset))).toEqual(offset);
  });

  it.each([
    null,
    '',
    'not json',
    '42',
    'null',
    '{"x":1}',
    '{"x":"1","y":2}',
    `{"x":${MAX_CALIBRATION_OFFSET_DEG + 1},"y":0}`,
  ])('rejects %j', (raw) => {
    expect(parseCalibration(raw)).toBeNull();
  });
});

describe('isValidCalibration', () => {
  it('accepts small offsets and rejects readings taken off a flat surface', () => {
    expect(isValidCalibration({ x: 1.5, y: -2 })).toBe(true);
    expect(isValidCalibration({ x: 0, y: 85 })).toBe(false);
    expect(isValidCalibration({ x: Number.NaN, y: 0 })).toBe(false);
  });
});

describe('twoPointOffset', () => {
  it('cancels the surface tilt and keeps only the sensor bias', () => {
    const bias = { x: 0.8, y: -0.3 };
    const surface = { x: 2, y: 1.5 };
    const first = { x: surface.x + bias.x, y: surface.y + bias.y };
    // Turning the device 180° flips the sign of the surface tilt only.
    const second = { x: -surface.x + bias.x, y: -surface.y + bias.y };

    const offset = twoPointOffset(first, second);
    expect(offset.x).toBeCloseTo(bias.x, 12);
    expect(offset.y).toBeCloseTo(bias.y, 12);
  });
});
