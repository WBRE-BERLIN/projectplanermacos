/** Puts spans [from, to] (inclusive) into as few rows as possible; returns the row of each span. */
export function packRows(spans: { from: number; to: number }[], gap = 0): number[] {
  const order = spans.map((_, i) => i).sort((a, b) => spans[a].from - spans[b].from || spans[b].to - spans[a].to);
  const ends: number[] = [];
  const rows = new Array<number>(spans.length).fill(0);
  for (const i of order) {
    let r = ends.findIndex((e) => e + gap < spans[i].from);
    if (r < 0) r = ends.length;
    ends[r] = spans[i].to;
    rows[i] = r;
  }
  return rows;
}

/** Monday of the week that holds the day. */
export function monday(d: number, wd: number): number {
  return d - ((wd + 6) % 7);
}
