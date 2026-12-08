/**
 * Pure, framework-free math for turning DeviceOrientation readings into
 * spirit-level readings.
 *
 * Coordinate conventions (W3C DeviceOrientation):
 *  - Device frame: x points to the right of the screen, y to the top of the
 *    screen and z out of the screen towards the user.
 *  - beta is the rotation about x, gamma the rotation about y.
 *
 * Tilt conventions used throughout the app (identical to beta/gamma for small
 * angles while the device lies flat):
 *  - `x` (left/right) is positive when the right edge is lower than the left.
 *  - `y` (front/back) is positive when the top edge is higher than the bottom.
 */

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Tilt in degrees along the two in-plane axes. */
export interface Tilt {
  readonly x: number;
  readonly y: number;
}

export const ZERO_TILT: Tilt = { x: 0, y: 0 };

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

const clampUnit = (value: number) => Math.min(1, Math.max(-1, value));

/**
 * Unit vector pointing up (against gravity), expressed in device coordinates.
 *
 * Derived from the Z-X'-Y'' Euler angles of the DeviceOrientation spec. The
 * vector is continuous even where beta/gamma jump (e.g. when the device stands
 * on an edge and gamma wraps from +90° to -90°), which is what makes the rest
 * of the pipeline free of gimbal-lock artefacts.
 */
export function upVectorFromOrientation(betaDeg: number, gammaDeg: number): Vec3 {
  const beta = betaDeg * DEG_TO_RAD;
  const gamma = gammaDeg * DEG_TO_RAD;
  const cosBeta = Math.cos(beta);
  return {
    x: -Math.sin(gamma) * cosBeta,
    y: Math.sin(beta),
    z: Math.cos(gamma) * cosBeta,
  };
}

/**
 * Angle between each in-plane device axis and the horizontal plane. This is
 * exactly what a tubular vial mounted along that axis would show, so it works
 * both when the device lies flat and when it stands on one of its edges.
 */
export function axisTiltFromUpVector(up: Vec3): Tilt {
  return {
    x: Math.asin(clampUnit(-up.x)) * RAD_TO_DEG,
    y: Math.asin(clampUnit(up.y)) * RAD_TO_DEG,
  };
}

export function subtractTilt(a: Tilt, b: Tilt): Tilt {
  return { x: a.x - b.x, y: a.y - b.y };
}

/** Normalises any angle to the range [0, 360). */
export function normalizeAngle(angleDeg: number): number {
  const normalized = angleDeg % 360;
  return normalized < 0 ? normalized + 360 : normalized;
}

/**
 * Converts a tilt measured in the device frame to the frame of the screen
 * content, which the browser rotates by `screenAngleDeg`
 * (`screen.orientation.angle`) when the device is turned to landscape.
 */
export function deviceTiltToScreen(tilt: Tilt, screenAngleDeg: number): Tilt {
  switch (normalizeAngle(Math.round(screenAngleDeg))) {
    case 0:
      return tilt;
    case 90:
      return { x: tilt.y, y: -tilt.x };
    case 180:
      return { x: -tilt.x, y: -tilt.y };
    case 270:
      return { x: -tilt.y, y: tilt.x };
    default: {
      // Not produced by real browsers, but keep the maths general: rotate the
      // bubble direction (-x, y) by the screen angle.
      const angle = screenAngleDeg * DEG_TO_RAD;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const bx = -tilt.x;
      const by = tilt.y;
      return { x: -(bx * cos - by * sin), y: bx * sin + by * cos };
    }
  }
}

/** Combined tilt from level, in degrees. */
export function tiltMagnitude(tilt: Tilt): number {
  return Math.hypot(tilt.x, tilt.y);
}

/**
 * Maps an angle to a normalised displacement in (-1, 1).
 *
 * A linear ±90° scale (what the app used before) moves the bubble barely a
 * pixel per degree, which makes the last, most important degrees invisible.
 * tanh keeps the response almost linear and very sensitive around zero while
 * smoothly saturating for large angles, like the curved vial of a real level.
 */
export function displacement(angleDeg: number, sensitivityDeg: number): number {
  return Math.tanh(angleDeg / sensitivityDeg);
}

/**
 * Bubble position inside a circular (bull's-eye) vial, normalised to the unit
 * disc and expressed in canvas coordinates (y grows downwards). The bubble
 * floats towards the highest point, i.e. away from the lower edge.
 */
export function circularBubbleOffset(
  tilt: Tilt,
  sensitivityDeg: number,
): { x: number; y: number } {
  const magnitude = tiltMagnitude(tilt);
  if (magnitude === 0) {
    return { x: 0, y: 0 };
  }
  const radius = displacement(magnitude, sensitivityDeg);
  return {
    x: (-tilt.x / magnitude) * radius,
    y: (-tilt.y / magnitude) * radius,
  };
}

/** Formats an angle with one decimal and without a confusing "-0.0". */
export function formatAngle(angleDeg: number): string {
  const rounded = Math.round(angleDeg * 10) / 10;
  return (rounded === 0 ? 0 : rounded).toFixed(1);
}

/**
 * Slope in millimetres per metre, the unit used on building sites
 * (1° ≈ 17.5 mm/m).
 */
export function slopeMmPerMetre(angleDeg: number): number {
  return Math.tan(angleDeg * DEG_TO_RAD) * 1000;
}

/** Formats a slope in mm/m with one decimal and without "-0.0". */
export function formatSlope(angleDeg: number): string {
  return formatAngle(slopeMmPerMetre(angleDeg));
}
