import {
  BarVial,
  CircleVial,
  DEFAULT_LAYOUT,
  REFERENCE_SIZE,
  Vial,
  bubbleTravel,
  drawBubbles,
  drawStaticLayer,
  levelZoneRadius,
  readVial,
  vialCenter,
} from './renderer';

const layout = DEFAULT_LAYOUT;
const circle = layout.vials.find((v): v is CircleVial => v.kind === 'circle')!;
const xBar = layout.vials.find(
  (v): v is BarVial => v.kind === 'bar' && v.axis === 'x',
)!;
const yBar = layout.vials.find(
  (v): v is BarVial => v.kind === 'bar' && v.axis === 'y',
)!;

const distanceFromCenter = (vial: Vial, x: number, y: number) => {
  const center = vialCenter(vial);
  return Math.hypot(x - center.x, y - center.y);
};

/** Minimal CanvasRenderingContext2D stand-in that records method calls. */
function recordingContext() {
  const calls: string[] = [];
  const gradient = { addColorStop: () => undefined };
  const ctx = new Proxy(
    {},
    {
      get: (_target, prop: string) => {
        if (prop === 'createLinearGradient' || prop === 'createRadialGradient') {
          return () => gradient;
        }
        return (..._args: unknown[]) => {
          calls.push(prop);
        };
      },
      set: () => true,
    },
  ) as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}

describe('layout', () => {
  it('fits every vial inside the reference canvas', () => {
    for (const vial of layout.vials) {
      if (vial.kind === 'circle') {
        expect(vial.cx - vial.outerRadius).toBeGreaterThanOrEqual(0);
        expect(vial.cy + vial.outerRadius).toBeLessThanOrEqual(REFERENCE_SIZE);
      } else {
        expect(vial.x + vial.width).toBeLessThanOrEqual(REFERENCE_SIZE);
        expect(vial.y + vial.height).toBeLessThanOrEqual(REFERENCE_SIZE);
      }
    }
  });
});

describe('readVial', () => {
  it('centres every bubble and reports level when there is no tilt', () => {
    for (const vial of layout.vials) {
      const reading = readVial(vial, { x: 0, y: 0 }, layout);
      const center = vialCenter(vial);
      expect(reading.bubbleX).toBeCloseTo(center.x);
      expect(reading.bubbleY).toBeCloseTo(center.y);
      expect(reading.level).toBe(true);
    }
  });

  it('keeps bubbles inside their vial for extreme tilts', () => {
    for (const vial of layout.vials) {
      for (const tilt of [
        { x: 90, y: 0 },
        { x: -90, y: 90 },
        { x: 0, y: -90 },
      ]) {
        const { bubbleX, bubbleY } = readVial(vial, tilt, layout);
        expect(distanceFromCenter(vial, bubbleX, bubbleY)).toBeLessThanOrEqual(
          bubbleTravel(vial, layout) + 1e-9,
        );
      }
    }
  });

  it('moves bar bubbles only along their own axis', () => {
    const tilt = { x: 3, y: -4 };
    expect(readVial(xBar, tilt, layout).bubbleY).toBe(vialCenter(xBar).y);
    expect(readVial(yBar, tilt, layout).bubbleX).toBe(vialCenter(yBar).x);
  });

  it('uses the combined tilt for the circular vial', () => {
    const t = layout.toleranceDeg * 0.8;
    // Each axis is within tolerance, but together they are not.
    expect(readVial(circle, { x: t, y: t }, layout).level).toBe(false);
    expect(readVial(xBar, { x: t, y: t }, layout).level).toBe(true);
    expect(readVial(yBar, { x: t, y: t }, layout).level).toBe(true);
  });

  it('keeps the bubble inside the level zone exactly while level', () => {
    for (const vial of layout.vials) {
      const zone = levelZoneRadius(vial, layout);
      const atLimit = readVial(
        vial,
        { x: layout.toleranceDeg, y: 0 },
        layout,
      );
      const beyond = readVial(
        vial,
        { x: layout.toleranceDeg * 3, y: 0 },
        layout,
      );
      if (vial === yBar) {
        continue; // Not affected by x tilt.
      }
      expect(atLimit.level).toBe(true);
      expect(
        distanceFromCenter(vial, atLimit.bubbleX, atLimit.bubbleY) +
          layout.bubbleRadius,
      ).toBeLessThanOrEqual(zone);
      expect(beyond.level).toBe(false);
    }
  });
});

describe('drawing', () => {
  it('draws the static layer and bubbles without errors', () => {
    const { ctx, calls } = recordingContext();
    drawStaticLayer(ctx, layout);
    drawBubbles(ctx, layout, { x: 1, y: -2 });
    expect(calls).toContain('fillRect');
    expect(calls.filter((c) => c === 'arc').length).toBeGreaterThan(
      layout.vials.length,
    );
  });
});
