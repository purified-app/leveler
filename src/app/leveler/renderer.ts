import { Tilt, circularBubbleOffset, displacement } from './tilt';

/** All geometry is expressed on a square reference canvas of this size. */
export const REFERENCE_SIZE = 300;

export interface CircleVial {
  readonly kind: 'circle';
  readonly cx: number;
  readonly cy: number;
  /** Radius of the inner track the bubble moves in. */
  readonly radius: number;
  /** Radius of the coloured disc behind the track. */
  readonly outerRadius: number;
}

export interface BarVial {
  readonly kind: 'bar';
  readonly axis: 'x' | 'y';
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type Vial = CircleVial | BarVial;

export interface LevelerTheme {
  readonly background: string;
  readonly line: string;
  readonly bubbleLevel: string;
  readonly bubbleNotLevel: string;
  readonly trackCenter: string;
  readonly trackEdge: string;
}

export interface LevelerLayout {
  readonly vials: readonly Vial[];
  readonly bubbleRadius: number;
  readonly zonePadding: number;
  readonly lineWidth: number;
  /** Tolerance (degrees) inside which a reading counts as level. */
  readonly toleranceDeg: number;
  /** Angle (degrees) that moves the bubble ~76 % of the way to the edge. */
  readonly sensitivityDeg: number;
  readonly theme: LevelerTheme;
}

export const DEFAULT_LAYOUT: LevelerLayout = {
  vials: [
    { kind: 'circle', cx: 120, cy: 120, radius: 100, outerRadius: 110 },
    { kind: 'bar', axis: 'y', x: 250, y: 10, width: 30, height: 220 },
    { kind: 'bar', axis: 'x', x: 10, y: 250, width: 220, height: 30 },
  ],
  bubbleRadius: 12,
  zonePadding: 3,
  lineWidth: 1.5,
  toleranceDeg: 0.5,
  sensitivityDeg: 10,
  theme: {
    background: '#212121',
    line: 'lightgrey',
    bubbleLevel: '#2e9d40',
    bubbleNotLevel: '#e53935',
    trackCenter: 'yellow',
    trackEdge: 'green',
  },
};

export interface VialReading {
  /** Bubble centre in reference coordinates. */
  readonly bubbleX: number;
  readonly bubbleY: number;
  readonly level: boolean;
}

/** Distance the bubble centre may travel from the vial centre. */
export function bubbleTravel(vial: Vial, layout: LevelerLayout): number {
  const halfLength =
    vial.kind === 'circle'
      ? vial.radius
      : (vial.axis === 'x' ? vial.width : vial.height) / 2;
  return halfLength - layout.bubbleRadius;
}

/**
 * Radius of the "level zone" marker. A bubble fully inside the marker means
 * the reading is within tolerance, so drawing and level detection always
 * agree.
 */
export function levelZoneRadius(vial: Vial, layout: LevelerLayout): number {
  const toleranceOffset =
    displacement(layout.toleranceDeg, layout.sensitivityDeg) *
    bubbleTravel(vial, layout);
  return toleranceOffset + layout.bubbleRadius + layout.zonePadding;
}

export function vialCenter(vial: Vial): { x: number; y: number } {
  return vial.kind === 'circle'
    ? { x: vial.cx, y: vial.cy }
    : { x: vial.x + vial.width / 2, y: vial.y + vial.height / 2 };
}

export function readVial(
  vial: Vial,
  tilt: Tilt,
  layout: LevelerLayout,
): VialReading {
  const center = vialCenter(vial);
  const travel = bubbleTravel(vial, layout);
  const tolerance = layout.toleranceDeg;

  if (vial.kind === 'circle') {
    const offset = circularBubbleOffset(tilt, layout.sensitivityDeg);
    return {
      bubbleX: center.x + offset.x * travel,
      bubbleY: center.y + offset.y * travel,
      level: Math.hypot(tilt.x, tilt.y) <= tolerance,
    };
  }

  const angle = vial.axis === 'x' ? tilt.x : tilt.y;
  const offset = -displacement(angle, layout.sensitivityDeg) * travel;
  return {
    bubbleX: vial.axis === 'x' ? center.x + offset : center.x,
    bubbleY: vial.axis === 'y' ? center.y + offset : center.y,
    level: Math.abs(angle) <= tolerance,
  };
}

/**
 * Draws the parts of the leveler that never change (tracks, scales, zone
 * markers). The result is meant to be cached in an offscreen canvas and only
 * redrawn on resize.
 */
export function drawStaticLayer(
  ctx: CanvasRenderingContext2D,
  layout: LevelerLayout,
): void {
  const { theme } = layout;
  ctx.fillStyle = theme.background;
  ctx.fillRect(0, 0, REFERENCE_SIZE, REFERENCE_SIZE);
  ctx.strokeStyle = theme.line;

  for (const vial of layout.vials) {
    if (vial.kind === 'circle') {
      drawCircleTrack(ctx, vial, layout);
    } else {
      drawBarTrack(ctx, vial, layout);
    }
  }
}

/** Draws the bubbles for the given (screen-frame, calibrated) tilt. */
export function drawBubbles(
  ctx: CanvasRenderingContext2D,
  layout: LevelerLayout,
  tilt: Tilt,
): void {
  for (const vial of layout.vials) {
    const reading = readVial(vial, tilt, layout);
    drawBubble(ctx, layout, reading);
  }
}

function drawCircleTrack(
  ctx: CanvasRenderingContext2D,
  vial: CircleVial,
  layout: LevelerLayout,
): void {
  const { cx, cy, radius, outerRadius } = vial;
  const { theme, lineWidth } = layout;

  const gradient = ctx.createRadialGradient(
    cx,
    cy,
    outerRadius * 0.1,
    cx,
    cy,
    outerRadius,
  );
  gradient.addColorStop(0, theme.trackCenter);
  gradient.addColorStop(1, theme.trackEdge);
  ctx.beginPath();
  ctx.arc(cx, cy, outerRadius, 0, 2 * Math.PI);
  ctx.fillStyle = gradient;
  ctx.fill();

  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, 2 * Math.PI);
  ctx.stroke();

  // Cross hair.
  ctx.lineWidth = lineWidth / 2;
  ctx.beginPath();
  ctx.moveTo(cx, cy - radius);
  ctx.lineTo(cx, cy + radius);
  ctx.moveTo(cx - radius, cy);
  ctx.lineTo(cx + radius, cy);
  ctx.stroke();

  // Level zone.
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  ctx.arc(cx, cy, levelZoneRadius(vial, layout), 0, 2 * Math.PI);
  ctx.stroke();

  // Bull's-eye.
  ctx.beginPath();
  ctx.arc(cx, cy, 2, 0, 2 * Math.PI);
  ctx.fillStyle = theme.line;
  ctx.fill();
}

function drawBarTrack(
  ctx: CanvasRenderingContext2D,
  vial: BarVial,
  layout: LevelerLayout,
): void {
  const { x, y, width, height, axis } = vial;
  const { theme, lineWidth } = layout;
  const center = vialCenter(vial);
  const horizontal = axis === 'x';

  const gradient = horizontal
    ? ctx.createLinearGradient(x, center.y, x + width, center.y)
    : ctx.createLinearGradient(center.x, y, center.x, y + height);
  gradient.addColorStop(0, theme.trackEdge);
  gradient.addColorStop(0.5, theme.trackCenter);
  gradient.addColorStop(1, theme.trackEdge);
  ctx.fillStyle = gradient;
  ctx.fillRect(x, y, width, height);

  ctx.lineWidth = lineWidth;
  ctx.strokeRect(x, y, width, height);

  // Centre line along the bar.
  ctx.lineWidth = lineWidth / 2;
  ctx.beginPath();
  if (horizontal) {
    ctx.moveTo(x, center.y);
    ctx.lineTo(x + width, center.y);
  } else {
    ctx.moveTo(center.x, y);
    ctx.lineTo(center.x, y + height);
  }
  ctx.stroke();

  // Level zone markers across the bar.
  const zone = levelZoneRadius(vial, layout);
  const inset = 4;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  for (const side of [-1, 1]) {
    if (horizontal) {
      const markerX = center.x + side * zone;
      ctx.moveTo(markerX, y + inset);
      ctx.lineTo(markerX, y + height - inset);
    } else {
      const markerY = center.y + side * zone;
      ctx.moveTo(x + inset, markerY);
      ctx.lineTo(x + width - inset, markerY);
    }
  }
  ctx.stroke();
}

function drawBubble(
  ctx: CanvasRenderingContext2D,
  layout: LevelerLayout,
  reading: VialReading,
): void {
  const { bubbleRadius: r, theme, lineWidth } = layout;
  const { bubbleX: bx, bubbleY: by } = reading;
  const color = reading.level ? theme.bubbleLevel : theme.bubbleNotLevel;

  const gradient = ctx.createRadialGradient(
    bx - r * 0.3,
    by - r * 0.3,
    r * 0.1,
    bx,
    by,
    r,
  );
  gradient.addColorStop(0, 'rgba(255, 255, 255, 0.7)');
  gradient.addColorStop(0.5, color);
  gradient.addColorStop(1, color);

  ctx.beginPath();
  ctx.arc(bx, by, r, 0, 2 * Math.PI);
  ctx.fillStyle = gradient;
  ctx.fill();
  ctx.strokeStyle = theme.line;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
}
