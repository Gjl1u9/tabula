(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.TabulaGraph = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  'use strict';

  function buildGraphIndex(atlas) {
    const mode = (atlas.meta && atlas.meta.mode) || 'source';
    const regions = [...(atlas.regions || [])].sort((a, b) => a.order - b.order);
    const nodes = [...(atlas.nodes || [])].sort((a, b) => a.order - b.order);
    const edges = [...(atlas.edges || [])];
    const rawCollections = mode === 'domain' && Array.isArray(atlas.readings)
      ? atlas.readings
      : (atlas.chapters || []);
    const chapters = [...rawCollections].sort((a, b) => a.order - b.order);
    const figures = [...(atlas.figures || [])].sort((a, b) => a.order - b.order);
    const timeline = atlas.timeline && Array.isArray(atlas.timeline.eras) ? atlas.timeline : null;

    const regionMap = new Map();
    const nodeMap = new Map();
    const chapMap = new Map();
    const figureMap = new Map();
    const edgesOut = new Map();
    const edgesIn = new Map();

    regions.forEach((r) => regionMap.set(r.id, r));
    nodes.forEach((n) => nodeMap.set(n.id, n));
    chapters.forEach((c) => chapMap.set(c.id, c));
    figures.forEach((f) => figureMap.set(f.id, f));

    for (const e of edges) {
      if (!edgesOut.has(e.from)) edgesOut.set(e.from, []);
      edgesOut.get(e.from).push(e);
      if (!edgesIn.has(e.to)) edgesIn.set(e.to, []);
      edgesIn.get(e.to).push(e);
    }

    return {
      mode,
      timeline,
      regions,
      regionMap,
      nodes,
      nodeMap,
      edges,
      edgesOut,
      edgesIn,
      chapters,
      chapMap,
      figures,
      figureMap,
    };
  }

  function computeEraSegments(timeline, xMin = 110, xMax = 2090) {
    if (!timeline || !Array.isArray(timeline.eras) || !timeline.eras.length) return [];
    const eras = timeline.eras;
    const segW = (xMax - xMin) / eras.length;
    return eras.map((era, i) => ({
      ...era,
      x0: xMin + i * segW,
      x1: xMin + (i + 1) * segW,
      xMid: xMin + (i + 0.5) * segW,
    }));
  }

  function yearToX(timeline, year, xMin = 110, xMax = 2090) {
    const segs = computeEraSegments(timeline, xMin, xMax);
    if (!segs.length || typeof year !== 'number') return (xMin + xMax) / 2;
    if (year <= segs[0].start_year) return segs[0].x0 + 24;
    const last = segs[segs.length - 1];
    if (year >= last.end_year) return last.x1 - 24;
    for (const seg of segs) {
      if (year >= seg.start_year && year <= seg.end_year) {
        const t = (year - seg.start_year) / Math.max(1, seg.end_year - seg.start_year);
        return Math.round(seg.x0 + t * (seg.x1 - seg.x0));
      }
    }
    return Math.round((xMin + xMax) / 2);
  }

  function strengthRank(strength) {
    return strength === 'strong' ? 2 : 1;
  }

  function getDirectLinks(index, nodeId) {
    const out = index.edgesOut.get(nodeId) || [];
    const inc = index.edgesIn.get(nodeId) || [];
    const down = out
      .map((e) => ({ node: index.nodeMap.get(e.to), relation: e.relation, strength: e.strength }))
      .filter((x) => x.node)
      .sort((a, b) => strengthRank(b.strength) - strengthRank(a.strength));
    const up = inc
      .map((e) => ({ node: index.nodeMap.get(e.from), relation: e.relation, strength: e.strength }))
      .filter((x) => x.node)
      .sort((a, b) => strengthRank(b.strength) - strengthRank(a.strength));
    return { up, down };
  }

  function computeLineage(index, nodeId, deepLineage = false) {
    const directUp = new Set();
    const directDown = new Set();
    const allUp = new Set();
    const allDown = new Set();
    const upEdges = new Set();
    const downEdges = new Set();

    if (!nodeId || !index.nodeMap.has(nodeId)) {
      return { directUp, directDown, allUp, allDown, upEdges, downEdges };
    }

    const { up, down } = getDirectLinks(index, nodeId);
    for (const item of up) {
      directUp.add(item.node.id);
      allUp.add(item.node.id);
      upEdges.add(`${item.node.id}->${nodeId}`);
    }
    for (const item of down) {
      directDown.add(item.node.id);
      allDown.add(item.node.id);
      downEdges.add(`${nodeId}->${item.node.id}`);
    }

    if (deepLineage) {
      const qUp = [...directUp];
      const seenUp = new Set([nodeId, ...directUp]);
      while (qUp.length) {
        const id = qUp.shift();
        for (const item of getDirectLinks(index, id).up) {
          upEdges.add(`${item.node.id}->${id}`);
          if (!seenUp.has(item.node.id)) {
            seenUp.add(item.node.id);
            allUp.add(item.node.id);
            qUp.push(item.node.id);
          }
        }
      }

      const qDown = [...directDown];
      const seenDown = new Set([nodeId, ...directDown]);
      while (qDown.length) {
        const id = qDown.shift();
        for (const item of getDirectLinks(index, id).down) {
          downEdges.add(`${id}->${item.node.id}`);
          if (!seenDown.has(item.node.id)) {
            seenDown.add(item.node.id);
            allDown.add(item.node.id);
            qDown.push(item.node.id);
          }
        }
      }
    }

    return { directUp, directDown, allUp, allDown, upEdges, downEdges };
  }

  function resolveVisualContext(index, mode, hoveredId = null, deepLineage = false) {
    const m = mode || { type: 'overview' };
    if (m.type === 'concept') {
      return { kind: 'concept', focusId: m.id, lin: computeLineage(index, m.id, deepLineage) };
    }
    if (m.type === 'chapter') {
      const ch = index.chapMap.get(m.id);
      const primary = new Set(ch ? ch.primary_node_ids || [] : []);
      const referenced = new Set((ch ? ch.referenced_node_ids || [] : []).filter((id) => !primary.has(id)));
      return { kind: 'chapter', primary, referenced };
    }
    if (m.type === 'figure') {
      const set = new Set(
        index.nodes.filter((n) => (n.figure_ids || []).includes(m.id)).map((n) => n.id)
      );
      return { kind: 'figure', set };
    }
    if (hoveredId && index.nodeMap.has(hoveredId)) {
      return { kind: 'hover', focusId: hoveredId, lin: computeLineage(index, hoveredId, deepLineage) };
    }
    return { kind: 'overview' };
  }

  function deriveNodeChapters(index, nodeId) {
    const covering = [];
    for (const ch of index.chapters) {
      if ((ch.primary_node_ids || []).includes(nodeId)) {
        covering.push({ ch, level: 'primary' });
      } else if ((ch.referenced_node_ids || []).includes(nodeId)) {
        covering.push({ ch, level: 'referenced' });
      }
    }
    return covering;
  }

  function deriveFigureChapters(index, figureId) {
    const relatedSet = new Set(
      index.nodes.filter((n) => (n.figure_ids || []).includes(figureId)).map((n) => n.id)
    );
    return index.chapters.filter(
      (ch) =>
        (ch.primary_node_ids || []).some((nid) => relatedSet.has(nid)) ||
        (ch.referenced_node_ids || []).some((nid) => relatedSet.has(nid))
    );
  }

  function filterChapters(chapters, groupFilter = 'all', query = '') {
    const q = (query || '').trim().toLowerCase();
    return chapters.filter((ch) => {
      if (groupFilter !== 'all' && ch.group !== groupFilter) return false;
      if (!q) return true;
      const hay = `${ch.label} ${ch.title} ${ch.subtitle || ''} ${ch.group || ''} ${ch.summary}`.toLowerCase();
      return hay.includes(q);
    });
  }

  function ensureNodeCoords(index) {
    const count = index.regions.length || 1;
    const bandTop = index.timeline ? 116 : 110;
    const bandBot = index.timeline ? 1052 : 1060;
    const bandH = (bandBot - bandTop) / count;
    index.regions.forEach((r, idx) => {
      const rNodes = index.nodes.filter((n) => n.region_id === r.id);
      const missing = rNodes.filter((n) => !Array.isArray(n.coords) || n.coords.length !== 2);
      if (!missing.length) return;
      const yMid = bandTop + idx * bandH + bandH * 0.5;
      if (index.timeline) {
        const sorted = [...rNodes].sort((a, b) => (a.year || 0) - (b.year || 0));
        sorted.forEach((n, ni) => {
          if (!Array.isArray(n.coords) || n.coords.length !== 2) {
            const x = yearToX(index.timeline, n.year, 140, 2060);
            const wave = (ni % 2 === 0 ? -1 : 1) * Math.min(34, bandH * 0.17);
            n.coords = [x, Math.round(yMid + wave)];
          }
        });
      } else {
        const xStart = idx >= count - 2 ? 560 : 180;
        const xEnd = 2020;
        const step = rNodes.length > 1 ? (xEnd - xStart) / (rNodes.length - 1) : 0;
        rNodes.forEach((n, ni) => {
          if (!Array.isArray(n.coords) || n.coords.length !== 2) {
            const wave = (ni % 2 === 0 ? -1 : 1) * Math.min(34, bandH * 0.16);
            n.coords = [Math.round(xStart + ni * step), Math.round(yMid + wave)];
          }
        });
      }
    });
  }

  function computeRegionBoxes(index) {
    const boxes = [];
    const total = index.regions.length;
    const fallbackH = Math.floor(960 / Math.max(1, total));
    index.regions.forEach((r, idx) => {
      const rNodes = index.nodes.filter((n) => n.region_id === r.id);
      let minX = 110;
      let maxX = 2090;
      let minY = 92 + idx * fallbackH;
      let maxY = minY + fallbackH - 28;
      if (rNodes.length) {
        minX = Math.max(76, Math.min(...rNodes.map((n) => n.coords[0])) - 108);
        maxX = Math.min(2122, Math.max(...rNodes.map((n) => n.coords[0])) + 114);
        minY = Math.max(82, Math.min(...rNodes.map((n) => n.coords[1])) - 76);
        maxY = Math.min(1082, Math.max(...rNodes.map((n) => n.coords[1])) + 74);
      }
      boxes.push({
        region: r,
        idx,
        x: minX,
        y: minY,
        w: Math.max(280, maxX - minX),
        h: Math.max(150, maxY - minY),
      });
    });

    const byY = [...boxes].sort((a, b) => a.y - b.y);
    for (let i = 1; i < byY.length; i++) {
      const prev = byY[i - 1];
      const cur = byY[i];
      const overlap = prev.y + prev.h + 20 - cur.y;
      if (overlap > 0) {
        const half = overlap / 2;
        prev.h = Math.max(130, prev.h - half);
        cur.y += half;
        cur.h = Math.max(130, cur.h - half);
      }
    }
    return boxes;
  }

  function findDirectionalNode(nodes, currentId, dir) {
    if (!Array.isArray(nodes) || !nodes.length) return null;
    const cur = nodes.find((n) => n.id === currentId);
    if (!cur || !Array.isArray(cur.coords)) return nodes[0] || null;

    const dirs = {
      right: [1, 0],
      left: [-1, 0],
      down: [0, 1],
      up: [0, -1],
    };
    const vec = dirs[dir];
    if (!vec) return null;
    const [ux, uy] = vec;
    const [x0, y0] = cur.coords;

    let bestStrict = null;
    let bestStrictScore = Infinity;
    let bestWide = null;
    let bestWideScore = Infinity;

    for (const n of nodes) {
      if (n.id === currentId || !Array.isArray(n.coords)) continue;
      const dx = n.coords[0] - x0;
      const dy = n.coords[1] - y0;
      const along = dx * ux + dy * uy;
      if (along <= 12) continue;
      const perp = Math.abs(dx * -uy + dy * ux);

      if (perp <= along * 1.45) {
        const score = along + perp * 2.2;
        if (score < bestStrictScore) {
          bestStrictScore = score;
          bestStrict = n;
        }
      }
      const wideScore = along + perp * 1.8;
      if (wideScore < bestWideScore) {
        bestWideScore = wideScore;
        bestWide = n;
      }
    }
    return bestStrict || bestWide;
  }

  return {
    buildGraphIndex,
    computeEraSegments,
    yearToX,
    getDirectLinks,
    computeLineage,
    resolveVisualContext,
    deriveNodeChapters,
    deriveFigureChapters,
    filterChapters,
    ensureNodeCoords,
    computeRegionBoxes,
    findDirectionalNode,
  };
});
