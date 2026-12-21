import type { Link, Task } from '../../core/types';

export const BOX_W = 190;
export const BOX_H = 74;
export const GAP_X = 56;
export const GAP_Y = 22;
const PAD = 24;

export interface NetNode {
  task: Task;
  /** row number in the table, starting at 1 */
  no: number;
  col: number;
  row: number;
  x: number;
  y: number;
}

export interface NetEdge {
  from: NetNode;
  to: NetNode;
  link: Link;
  d: string;
  head: string;
  /** where a label can stand */
  lx: number;
  ly: number;
}

export interface NetLayout {
  nodes: NetNode[];
  edges: NetEdge[];
  width: number;
  height: number;
}

/**
 * Column = longest chain of predecessors; inside a column the order of the table.
 * Links that close a circle are ignored for the columns.
 */
export function layoutNetwork(tasks: Task[], opts: { summaries?: boolean } = {}): NetLayout {
  const shown = tasks.map((task, i) => ({ task, no: i + 1 })).filter(({ task }) => !task.inactive && (opts.summaries || !task.summary));
  const ids = new Set(shown.map((s) => s.task.id));
  const byId = new Map(shown.map((s) => [s.task.id, s.task]));
  const col = new Map<number, number>();
  const state = new Map<number, 1 | 2>();
  // iterative depth-first walk, so that long chains do not overflow the stack
  for (const s of shown) {
    if (state.has(s.task.id)) continue;
    const stack: { t: Task; i: number }[] = [{ t: s.task, i: 0 }];
    state.set(s.task.id, 1);
    while (stack.length) {
      const top = stack[stack.length - 1];
      const preds = top.t.preds.filter((l) => ids.has(l.pred));
      if (top.i < preds.length) {
        const pid = preds[top.i++].pred;
        if (!state.has(pid)) {
          state.set(pid, 1);
          stack.push({ t: byId.get(pid)!, i: 0 });
        }
        continue;
      }
      let c = 0;
      // predecessors still "in progress" belong to a circle and do not count
      for (const l of preds) if (state.get(l.pred) === 2) c = Math.max(c, (col.get(l.pred) ?? 0) + 1);
      col.set(top.t.id, c);
      state.set(top.t.id, 2);
      stack.pop();
    }
  }
  const rows: number[] = [];
  const nodes: NetNode[] = shown.map(({ task, no }) => {
    const c = col.get(task.id) ?? 0;
    const row = rows[c] ?? 0;
    rows[c] = row + 1;
    return { task, no, col: c, row, x: PAD + c * (BOX_W + GAP_X), y: PAD + row * (BOX_H + GAP_Y) };
  });
  const nodeOf = new Map(nodes.map((n) => [n.task.id, n]));
  const edges: NetEdge[] = [];
  for (const to of nodes) {
    for (const link of to.task.preds) {
      const from = nodeOf.get(link.pred);
      if (!from) continue;
      const x1 = from.x + BOX_W;
      const y1 = from.y + BOX_H / 2;
      const x2 = to.x;
      const y2 = to.y + BOX_H / 2;
      let d: string;
      if (to.col > from.col) {
        // run in the gap right before the target column
        const mx = x2 - GAP_X / 2;
        if (to.col === from.col + 1 || y1 === y2) d = y1 === y2 && to.col === from.col + 1 ? `M${x1},${y1}H${x2}` : to.col === from.col + 1 ? `M${x1},${y1}H${mx}V${y2}H${x2}` : `M${x1},${y1}H${x1 + GAP_X / 2}V${from.y + BOX_H + GAP_Y / 2}H${mx}V${y2}H${x2}`;
        else d = `M${x1},${y1}H${x1 + GAP_X / 2}V${to.y - GAP_Y / 2}H${mx}V${y2}H${x2}`;
      } else {
        // backwards or within a column: around the boxes through the gap between rows
        const gy = to.y - GAP_Y / 2;
        d = `M${x1},${y1}H${x1 + GAP_X / 2 - 8}V${gy}H${x2 - GAP_X / 2 + 8}V${y2}H${x2}`;
      }
      edges.push({ from, to, link, d, head: `${x2},${y2} ${x2 - 8},${y2 - 4.5} ${x2 - 8},${y2 + 4.5}`, lx: x2 - GAP_X / 2 + 3, ly: y2 - 5 });
    }
  }
  const cols = rows.length || 1;
  const maxRows = Math.max(1, ...rows.filter((r) => r !== undefined));
  return { nodes, edges, width: PAD * 2 + cols * (BOX_W + GAP_X) - GAP_X, height: PAD * 2 + maxRows * (BOX_H + GAP_Y) - GAP_Y };
}
