/**
 * The order after a drag: the rows named in `ids` swap places among the positions they already hold, so hidden or
 * filtered-out rows stay where they are. Mirrors the reorder endpoints. `list` must already be in its current order.
 */
export function applyOrder<T extends { id: number; sequence: number }>(list: T[], ids: number[]): T[] {
  const byId = new Map(list.map((row) => [row.id, row]));
  const moving = new Set(ids);
  let next = 0;
  return list.map((row, sequence) => {
    const picked = moving.has(row.id) ? byId.get(ids[next++]) ?? row : row;
    return { ...picked, sequence };
  });
}
