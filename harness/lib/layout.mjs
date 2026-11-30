// JS port of plugins/tabula/skills/tabula-atlas/scripts/layout_atlas.py for the desktop app (no Python).
// tests/parity.test.mjs requires the same coordinates and warnings as the Python script; change
// both together. Regions become horizontal bands (top to bottom by `order`) on the 2200 x 1180
// canvas:
// - source mode: nodes run left to right in `order`, zig-zagging around the band's midline;
// - domain mode with a timeline: x follows `year` on the app's equal-width era axis;
// - domain mode without one: each band runs left to right in prerequisite order.
import { CARTOUCHE_ZONE, COMPASS_CENTER, COMPASS_CLEARANCE, MIN_NODE_SPACING, NODE_X_RANGE } from './validate.mjs';

const BAND_TOP = 135;
const BAND_BOTTOM = 1015;
const X_START = 210;
const X_START_CLEAR_ORNAMENTS = 570;
const X_END = 1990;
const ORNAMENT_TOP = COMPASS_CENTER[1] - COMPASS_CLEARANCE; // bands reaching below this avoid the lower-left
const SPACING = MIN_NODE_SPACING + 8;

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Python's round(): halves go to the even neighbour. */
export function pyRound(x) {
  const f = Math.floor(x);
  const d = x - f;
  if (d > 0.5) return f + 1;
  if (d < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}

function blocked(x, y) {
  const [x0, x1, y0, y1] = CARTOUCHE_ZONE;
  return dist([x, y], COMPASS_CENTER) < COMPASS_CLEARANCE || (x0 <= x && x <= x1 && y0 <= y && y <= y1);
}

/** Mirror of TabulaGraph.yearToX (app/graph.js). */
export function yearToX(eras, year, xMin = 110, xMax = 2090) {
  const segW = (xMax - xMin) / eras.length;
  if (year <= eras[0].start_year) return xMin + 24;
  if (year >= eras.at(-1).end_year) return xMax - 24;
  for (let i = 0; i < eras.length; i++) {
    const era = eras[i];
    if (era.start_year <= year && year <= era.end_year) {
      const t = (year - era.start_year) / Math.max(1, era.end_year - era.start_year);
      return pyRound(xMin + i * segW + t * segW);
    }
  }
  return (xMin + xMax) / 2;
}

/** Longest chain of edges leading to each node (0 for foundations); cycles are cut. */
export function prerequisiteDepth(nodes, edges) {
  const ids = new Set(nodes.map((n) => n.id));
  const ups = new Map([...ids].map((i) => [i, []]));
  for (const e of edges) if (ids.has(e.from) && ids.has(e.to)) ups.get(e.to).push(e.from);
  const memo = new Map();
  const walk = (id, seen) => {
    if (memo.has(id)) return memo.get(id);
    const next = new Set([...seen, id]);
    const d = Math.max(0, ...ups.get(id).filter((u) => !seen.has(u)).map((u) => walk(u, next) + 1));
    memo.set(id, d);
    return d;
  };
  return new Map([...ids].map((i) => [i, walk(i, new Set())]));
}

const signed = (n) => (n >= 0 ? `+${n}` : String(n));

/**
 * Assign `coords` to nodes in place. `all` recomputes every node; otherwise only nodes without
 * coords are placed. Returns the warnings layout_atlas.py would print.
 */
export function layoutAtlas(data, { all = true } = {}) {
  const domain = data.meta.mode === 'domain';
  const eras = data.timeline?.eras || [];
  const depth = domain && !eras.length ? prerequisiteDepth(data.nodes, data.edges) : new Map();
  const regions = [...data.regions].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const bandH = (BAND_BOTTOM - BAND_TOP) / regions.length;
  const amp = Math.max(0, Math.min(40, bandH * 0.2, (bandH - SPACING) / 2)); // keeps adjacent bands >= SPACING apart

  if (all) for (const n of data.nodes) delete n.coords;
  const placed = data.nodes.filter((n) => Array.isArray(n.coords)).map((n) => n.coords);
  const warnings = [];
  const free = (x, y) => !blocked(x, y) && placed.every((p) => dist([x, y], p) >= SPACING);

  regions.forEach((region, idx) => {
    const top = BAND_TOP + idx * bandH;
    const bottom = BAND_TOP + (idx + 1) * bandH;
    const mid = (top + bottom) / 2;
    const xStart = bottom > ORNAMENT_TOP ? X_START_CLEAR_ORNAMENTS : X_START;
    const todo = data.nodes.filter((n) => n.region_id === region.id && !Array.isArray(n.coords));
    if (!todo.length) return;

    if (!domain) {
      todo.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      const step = todo.length > 1 ? (X_END - xStart) / (todo.length - 1) : 0;
      if (todo.length > 1 && Math.hypot(step, 2 * amp) < MIN_NODE_SPACING) {
        warnings.push(`Region '${region.id}' has ${todo.length} nodes, too many for one band; split the region or merge nodes`);
      }
      todo.forEach((n, i) => {
        const x = todo.length > 1 ? xStart + i * step : (xStart + X_END) / 2;
        const y = mid + (i % 2 === 0 ? -amp : amp);
        n.coords = [pyRound(x), pyRound(y)];
        placed.push(n.coords);
      });
      return;
    }

    const key = (n) => [depth.get(n.id) ?? 0, n.year ?? 0, n.order ?? 0];
    todo.sort((a, b) => { const x = key(a); const y = key(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; });
    todo.forEach((n, i) => {
      let yOffsets = i % 2 === 0 ? [-amp, amp, 0, -2 * amp, 2 * amp] : [amp, -amp, 0, 2 * amp, -2 * amp];
      yOffsets = yOffsets.filter((o) => top + 25 <= mid + o && mid + o <= bottom - 25);
      if (!yOffsets.length) yOffsets = [0];
      let baseX;
      if (eras.length && Number.isInteger(n.year)) baseX = yearToX(eras, n.year);
      // Each band spans the full width on its own, in prerequisite order (see layout_atlas.py).
      else if (depth.size) baseX = todo.length > 1 ? xStart + (X_END - xStart) * (i / (todo.length - 1)) : (xStart + X_END) / 2;
      else baseX = (xStart + X_END) / 2;
      baseX = Math.min(Math.max(baseX, NODE_X_RANGE[0]), NODE_X_RANGE[1]);
      let spot = null;
      for (const shift of [0, 45, -45, 90, -90, 135, -135, 180, 225, 270, 315, 360]) {
        const x = Math.min(Math.max(baseX + shift, NODE_X_RANGE[0]), NODE_X_RANGE[1]);
        const o = yOffsets.find((off) => free(x, mid + off));
        if (o !== undefined) {
          spot = [x, mid + o];
          if (Math.abs(shift) > 90) warnings.push(`Node '${n.id}' moved ${signed(shift)}px from its year position to find space`);
          break;
        }
      }
      if (!spot) {
        warnings.push(`Node '${n.id}' found no free spot in region '${region.id}'; place it by hand`);
        spot = [baseX, mid];
      }
      n.coords = [pyRound(spot[0]), pyRound(spot[1])];
      placed.push(n.coords);
    });
  });
  return warnings;
}
