const formatCoord = (value: number) => {
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
};

/**
 * Smooth curve through every reading. The stroke passes through each point,
 * so a dot drawn on a reading sits on the line.
 */
export const curvePointsPath = (points: { x: number; y: number }[]) => {
  const first = points[0];
  if (!first) return '';
  if (points.length === 1)
    return `M ${formatCoord(first.x)} ${formatCoord(first.y)}`;
  const second = points[1];
  if (!second) return `M ${formatCoord(first.x)} ${formatCoord(first.y)}`;
  if (points.length === 2) {
    return `M ${formatCoord(first.x)} ${formatCoord(first.y)} L ${formatCoord(
      second.x,
    )} ${formatCoord(second.y)}`;
  }

  let path = `M ${formatCoord(first.x)} ${formatCoord(first.y)}`;
  for (let index = 0; index < points.length - 1; index++) {
    const p0 = points[index - 1] ?? points[index];
    const p1 = points[index];
    const p2 = points[index + 1];
    const p3 = points[index + 2] ?? p2;
    if (!p0 || !p1 || !p2 || !p3) continue;
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    // Keep each segment inside its endpoints so a flat zero stays on the
    // baseline instead of bowing into negative energy.
    const low = Math.min(p1.y, p2.y);
    const high = Math.max(p1.y, p2.y);
    const cp1y = Math.min(high, Math.max(low, p1.y + (p2.y - p0.y) / 6));
    const cp2y = Math.min(high, Math.max(low, p2.y - (p3.y - p1.y) / 6));
    path += ` C ${formatCoord(cp1x)} ${formatCoord(cp1y)} ${formatCoord(
      cp2x,
    )} ${formatCoord(cp2y)} ${formatCoord(p2.x)} ${formatCoord(p2.y)}`;
  }
  return path;
};
