const required=[0,11,12,23,24,27,28];
export function fullBodyVisible(points) {
  if (!points) return false;
  return required.every(i => {
    const p=points[i];
    return p && (p.visibility ?? 1) >= .55 && p.x >= .025 && p.x <= .975 && p.y >= .025 && p.y <= .975;
  });
}
