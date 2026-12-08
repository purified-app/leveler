import {
  Tilt,
  axisTiltFromUpVector,
  circularBubbleOffset,
  deviceTiltToScreen,
  displacement,
  formatAngle,
  formatSlope,
  normalizeAngle,
  slopeMmPerMetre,
  subtractTilt,
  tiltMagnitude,
  upVectorFromOrientation,
} from './tilt';

const tiltFrom = (beta: number, gamma: number): Tilt =>
  axisTiltFromUpVector(upVectorFromOrientation(beta, gamma));

const expectTilt = (actual: Tilt, expected: Tilt, digits = 9) => {
  expect(actual.x).toBeCloseTo(expected.x, digits);
  expect(actual.y).toBeCloseTo(expected.y, digits);
};

describe('upVectorFromOrientation', () => {
  it('points out of the screen when the device lies flat', () => {
    const up = upVectorFromOrientation(0, 0);
    expect(up.x).toBeCloseTo(0);
    expect(up.y).toBeCloseTo(0);
    expect(up.z).toBeCloseTo(1);
  });

  it('points along +y when the device stands upright in portrait', () => {
    const up = upVectorFromOrientation(90, 0);
    expect(up.x).toBeCloseTo(0);
    expect(up.y).toBeCloseTo(1);
    expect(up.z).toBeCloseTo(0);
  });

  it('always returns a unit vector', () => {
    for (const [beta, gamma] of [
      [12, -34],
      [-170, 80],
      [95, -89],
    ]) {
      const { x, y, z } = upVectorFromOrientation(beta, gamma);
      expect(Math.hypot(x, y, z)).toBeCloseTo(1, 12);
    }
  });
});

describe('axisTiltFromUpVector', () => {
  it('matches beta and gamma for single-axis tilts of a flat device', () => {
    expectTilt(tiltFrom(0, 3.5), { x: 3.5, y: 0 });
    expectTilt(tiltFrom(-2, 0), { x: 0, y: -2 });
  });

  it('measures rotation in the screen plane when the device stands on its bottom edge', () => {
    // An upright device turned 5° clockwise (right edge down) is reported by
    // browsers with gamma at its ±90° limit and beta = 90° - 5°.
    expectTilt(tiltFrom(85, 90), { x: 5, y: 85 });
  });

  it('is continuous across the gamma wrap-around', () => {
    // The same physical orientation expressed on both sides of gamma = ±90°.
    expectTilt(tiltFrom(60, 89.999), tiltFrom(120, -89.999), 3);
  });
});

describe('subtractTilt', () => {
  it('removes a calibration offset per axis', () => {
    expect(subtractTilt({ x: 1.5, y: -2 }, { x: 0.5, y: 1 })).toEqual({
      x: 1,
      y: -3,
    });
  });
});

describe('normalizeAngle', () => {
  it('maps any angle into [0, 360)', () => {
    expect(normalizeAngle(0)).toBe(0);
    expect(normalizeAngle(-90)).toBe(270);
    expect(normalizeAngle(450)).toBe(90);
    expect(normalizeAngle(360)).toBe(0);
  });
});

describe('deviceTiltToScreen', () => {
  const tilt: Tilt = { x: 2, y: 5 };

  it('leaves portrait readings unchanged', () => {
    expect(deviceTiltToScreen(tilt, 0)).toEqual(tilt);
  });

  it('swaps axes for landscape (device turned counter-clockwise)', () => {
    expect(deviceTiltToScreen(tilt, 90)).toEqual({ x: 5, y: -2 });
  });

  it('inverts both axes for upside-down portrait', () => {
    expect(deviceTiltToScreen(tilt, 180)).toEqual({ x: -2, y: -5 });
  });

  it('swaps axes for landscape (device turned clockwise), also when given as -90', () => {
    expect(deviceTiltToScreen(tilt, 270)).toEqual({ x: -5, y: 2 });
    expect(deviceTiltToScreen(tilt, -90)).toEqual({ x: -5, y: 2 });
  });

  it('agrees with the general rotation for arbitrary angles', () => {
    const at45 = deviceTiltToScreen(tilt, 45);
    expect(tiltMagnitude(at45)).toBeCloseTo(tiltMagnitude(tilt));
    // Rotating twice by 45° must equal one 90° rotation.
    expectTilt(deviceTiltToScreen(at45, 45), deviceTiltToScreen(tilt, 90));
  });
});

describe('displacement', () => {
  it('is zero at level and odd-symmetric', () => {
    expect(displacement(0, 15)).toBe(0);
    expect(displacement(-4, 15)).toBeCloseTo(-displacement(4, 15));
  });

  it('stays within (-1, 1) even for extreme angles', () => {
    expect(displacement(90, 15)).toBeLessThanOrEqual(1);
    expect(displacement(-180, 15)).toBeGreaterThanOrEqual(-1);
  });

  it('is far more sensitive near zero than a linear ±90° scale', () => {
    expect(displacement(1, 15)).toBeGreaterThan(5 * (1 / 90));
  });
});

describe('circularBubbleOffset', () => {
  it('centres the bubble when level', () => {
    expect(circularBubbleOffset({ x: 0, y: 0 }, 15)).toEqual({ x: 0, y: 0 });
  });

  it('moves the bubble towards the raised edge', () => {
    // Right edge down -> bubble moves left.
    expect(circularBubbleOffset({ x: 3, y: 0 }, 15).x).toBeLessThan(0);
    // Top edge up -> bubble moves up (negative canvas y).
    expect(circularBubbleOffset({ x: 0, y: 3 }, 15).y).toBeLessThan(0);
  });

  it('never leaves the unit disc', () => {
    const { x, y } = circularBubbleOffset({ x: 80, y: -80 }, 15);
    expect(Math.hypot(x, y)).toBeLessThanOrEqual(1);
  });
});

describe('formatAngle', () => {
  it('uses one decimal', () => {
    expect(formatAngle(1.26)).toBe('1.3');
    expect(formatAngle(-12)).toBe('-12.0');
  });

  it('never shows negative zero', () => {
    expect(formatAngle(-0.04)).toBe('0.0');
    expect(formatAngle(-0)).toBe('0.0');
  });
});

describe('slopeMmPerMetre', () => {
  it('converts degrees to millimetres per metre', () => {
    expect(slopeMmPerMetre(0)).toBe(0);
    expect(slopeMmPerMetre(45)).toBeCloseTo(1000, 9);
    expect(slopeMmPerMetre(1)).toBeCloseTo(17.455, 3);
    expect(slopeMmPerMetre(-1)).toBeCloseTo(-17.455, 3);
  });

  it('formats without negative zero', () => {
    expect(formatSlope(1)).toBe('17.5');
    expect(formatSlope(-0.001)).toBe('0.0');
  });
});
