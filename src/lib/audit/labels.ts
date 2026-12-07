const LABEL_GAP = 4;
const EDGE = 2;

export type LabelRequest = {
  id: string;
  left: number;
  top: number;
  width: number;
  height: number;
  labelWidth: number;
  labelHeight?: number;
};

type Placed = { left: number; top: number; width: number; height: number };

export function estimateLabelWidth(text: string) {
  // IBM Plex Mono at 9px, plus horizontal padding.
  return Math.min(230, Math.round(text.length * 5.5) + 12);
}

function overlap(a: Placed, b: Placed) {
  const x = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left);
  const y = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top);
  return x > 0 && y > 0 ? x * y : 0;
}

/**
 * Greedy label placement: prefer above the box, then below, then inside, and
 * keep every chip inside the frame without covering an already placed chip.
 */
export function placeLabelRects(items: LabelRequest[], containerWidth: number, containerHeight: number) {
  const placed: Placed[] = [];
  const result = new Map<string, { left: number; top: number }>();
  const ordered = [...items].sort((a, b) => (a.top === b.top ? a.left - b.left : a.top - b.top));

  for (const item of ordered) {
    const width = Math.max(24, item.labelWidth);
    const height = item.labelHeight ?? 16;
    const clampLeft = (left: number) => Math.min(Math.max(left, EDGE), Math.max(EDGE, containerWidth - width - EDGE));
    const clampTop = (top: number) => Math.min(Math.max(top, EDGE), Math.max(EDGE, containerHeight - height - EDGE));

    const candidates = [
      { left: clampLeft(item.left), top: clampTop(item.top - height - LABEL_GAP) },
      { left: clampLeft(item.left + item.width - width), top: clampTop(item.top - height - LABEL_GAP) },
      { left: clampLeft(item.left), top: clampTop(item.top + item.height + LABEL_GAP) },
      { left: clampLeft(item.left + item.width - width), top: clampTop(item.top + item.height + LABEL_GAP) },
      { left: clampLeft(item.left + 3), top: clampTop(item.top + 3) },
    ];

    let chosen = candidates.find((candidate) => {
      const rect = { ...candidate, width, height };
      return placed.every((other) => overlap(rect, other) === 0);
    });

    if (!chosen) {
      chosen = candidates.reduce<{ left: number; top: number; cost: number }>((best, candidate) => {
        const rect = { ...candidate, width, height };
        const cost = placed.reduce((sum, other) => sum + overlap(rect, other), 0);
        return cost < best.cost ? { ...candidate, cost } : best;
      }, { ...candidates[0], cost: Number.POSITIVE_INFINITY });
    }

    result.set(item.id, { left: chosen.left, top: chosen.top });
    placed.push({ left: chosen.left, top: chosen.top, width, height });
  }

  return result;
}
