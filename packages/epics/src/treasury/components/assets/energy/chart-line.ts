/** Straight segments through every reading, so each dot sits on the stroke. */
export const connectPointsPath = (points: { x: number; y: number }[]) => {
  const first = points[0];
  if (!first) return '';
  let path = `M ${first.x} ${first.y}`;
  for (let i = 1; i < points.length; i++) {
    const point = points[i];
    if (!point) continue;
    path += ` L ${point.x} ${point.y}`;
  }
  return path;
};
