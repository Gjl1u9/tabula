// JS port of scripts/validate_atlas.py, so the desktop app validates atlases without Python.
// The Python validator stays the skill's tool and the reference: tests/parity.test.mjs runs both
// on the same atlases and requires identical error lists. Change both together.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA_CANDIDATES = [
  path.resolve(HERE, '..', '..', 'schema', 'atlas.schema.json'),
  path.resolve(HERE, '..', '..', 'plugins', 'tabula', 'skills', 'tabula-atlas', 'schema', 'atlas.schema.json'),
];

// Logical canvas is 2200 x 1180. Ornaments drawn by the Atlas/Chart editions occupy fixed spots.
export const NODE_X_RANGE = [150, 2050];
export const NODE_Y_RANGE = [110, 1040];
export const COMPASS_CENTER = [252, 735];
export const COMPASS_CLEARANCE = 110;
export const CARTOUCHE_ZONE = [0, 500, 840, 1180]; // x0, x1, y0, y1
export const MIN_NODE_SPACING = 120;

const PORTRAIT_DATA_URI = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const MAX_PORTRAIT_CHARS = 96 * 1024;

// ---------------------------------------------------------------- Python-compatible formatting

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const len = (s) => [...s].length; // Python counts code points

/** Python's repr() for the JSON values the messages print. */
export function pyRepr(v) {
  if (v === null || v === undefined) return 'None';
  if (v === true) return 'True';
  if (v === false) return 'False';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(v);
  if (typeof v === 'string') {
    const q = v.includes("'") && !v.includes('"') ? '"' : "'";
    let out = '';
    for (const ch of v) {
      if (ch === '\\') out += '\\\\';
      else if (ch === q) out += `\\${q}`;
      else if (ch === '\n') out += '\\n';
      else if (ch === '\r') out += '\\r';
      else if (ch === '\t') out += '\\t';
      else if (ch.codePointAt(0) < 0x20 || ch.codePointAt(0) === 0x7f) out += `\\x${ch.codePointAt(0).toString(16).padStart(2, '0')}`;
      else out += ch;
    }
    return `${q}${out}${q}`;
  }
  if (Array.isArray(v)) return `[${v.map(pyRepr).join(', ')}]`;
  if (isObj(v)) return `{${Object.entries(v).map(([k, x]) => `${pyRepr(k)}: ${pyRepr(x)}`).join(', ')}}`;
  return String(v);
}
const tuple = (a) => `(${a.map(pyRepr).join(', ')})`;
const pyType = (v) => (v === null ? 'NoneType' : Array.isArray(v) ? 'list' : typeof v === 'boolean' ? 'bool' : typeof v === 'string' ? 'str'
  : typeof v === 'number' ? (Number.isInteger(v) ? 'int' : 'float') : isObj(v) ? 'dict' : typeof v);
const title = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
// Python `x in set` for JSON values (ids are strings; anything else never matches a string id).
const has = (set, v) => set.has(v);

// ---------------------------------------------------------------- schema

function schemaErrors(value, schema, at, errors) {
  const typ = schema.type;
  const typeOk = {
    object: isObj(value), array: Array.isArray(value), string: typeof value === 'string',
    integer: typeof value === 'number' && Number.isInteger(value), number: typeof value === 'number', boolean: typeof value === 'boolean',
  };
  if (typ && typeOk[typ] === false) { errors.push(`${at}: expected ${typ}, got ${pyType(value)}`); return; }
  if ('const' in schema && value !== schema.const) errors.push(`${at}: must equal ${pyRepr(schema.const)}`);
  if ('enum' in schema && !schema.enum.includes(value)) errors.push(`${at}: ${pyRepr(value)} not in ${pyRepr(schema.enum)}`);
  if (typeof value === 'string') {
    if (len(value) < (schema.minLength || 0)) errors.push(`${at}: empty string`);
    if ('pattern' in schema && !new RegExp(schema.pattern, 'u').test(value)) errors.push(`${at}: ${pyRepr(value)} does not match ${schema.pattern}`);
  }
  if (typeof value === 'number' && 'minimum' in schema && value < schema.minimum) errors.push(`${at}: ${value} < minimum ${schema.minimum}`);
  if (isObj(value)) {
    const props = schema.properties || {};
    for (const key of schema.required || []) if (!(key in value)) errors.push(`${at}: missing required key ${pyRepr(key)}`);
    if (schema.additionalProperties === false) for (const key of Object.keys(value)) if (!(key in props)) errors.push(`${at}: unknown key ${pyRepr(key)}`);
    for (const [key, sub] of Object.entries(props)) if (key in value) schemaErrors(value[key], sub, `${at}.${key}`, errors);
  }
  if (Array.isArray(value)) {
    const min = schema.minItems || 0;
    const max = 'maxItems' in schema ? schema.maxItems : Infinity;
    if (value.length < min || value.length > max) errors.push(`${at}: has ${value.length} items, allowed ${min}..${'maxItems' in schema ? schema.maxItems : 'any'}`);
    const prefix = schema.prefixItems || [];
    value.forEach((item, i) => {
      const sub = i < prefix.length ? prefix[i] : schema.items;
      if (sub) schemaErrors(item, sub, `${at}[${i}]`, errors);
    });
  }
}

// ---------------------------------------------------------------- layout

function layoutErrors(nodes) {
  const errors = [];
  const placed = nodes.filter((n) => Array.isArray(n.coords) && n.coords.length === 2);
  for (const n of placed) {
    const [x, y] = n.coords;
    if (!(NODE_X_RANGE[0] <= x && x <= NODE_X_RANGE[1] && NODE_Y_RANGE[0] <= y && y <= NODE_Y_RANGE[1])) {
      errors.push(`Node ${pyRepr(n.id)} coords ${pyRepr(n.coords)} outside x ${tuple(NODE_X_RANGE)} / y ${tuple(NODE_Y_RANGE)}`);
    }
    if (dist([x, y], COMPASS_CENTER) < COMPASS_CLEARANCE) errors.push(`Node ${pyRepr(n.id)} coords ${pyRepr(n.coords)} sit on the compass rose at ${tuple(COMPASS_CENTER)}`);
    const [x0, x1, y0, y1] = CARTOUCHE_ZONE;
    if (x0 <= x && x <= x1 && y0 <= y && y <= y1) errors.push(`Node ${pyRepr(n.id)} coords ${pyRepr(n.coords)} sit under the title cartouche (x<${x1}, y>${y0})`);
  }
  for (let i = 0; i < placed.length; i++) {
    for (let j = i + 1; j < placed.length; j++) {
      if (dist(placed[i].coords, placed[j].coords) < MIN_NODE_SPACING) errors.push(`Nodes ${pyRepr(placed[i].id)} and ${pyRepr(placed[j].id)} are closer than ${MIN_NODE_SPACING}px`);
    }
  }
  return errors;
}

// ---------------------------------------------------------------- excerpts

export function norm(s) {
  return s.replace(/“/g, '"').replace(/”/g, '"').replace(/‘/g, "'").replace(/’/g, "'")
    .replace(/\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

// ---------------------------------------------------------------- semantics

function checkSemantics(data, sourceDir) {
  const errors = [];
  if (data.schema_version !== '1.0') errors.push(`Unsupported schema_version: ${pyRepr(data.schema_version)} (expected '1.0')`);
  for (const key of ['meta', 'regions', 'nodes', 'edges']) if (!(key in data)) errors.push(`Missing required top-level key: ${key}`);
  if (errors.length) return errors;

  const mode = data.meta.mode ?? 'source';
  const collectionKey = mode === 'domain' && 'readings' in data ? 'readings' : 'chapters';
  if (!(collectionKey in data)) { errors.push(`Missing required collection key for mode=${pyRepr(mode)}: ${collectionKey}`); return errors; }

  // A domain atlas is either historical (a timeline, every node dated) or conceptual (no timeline).
  const timeline = mode === 'domain' ? data.timeline : undefined;
  if (timeline !== undefined && timeline !== null) {
    if (!Array.isArray(timeline.eras) || !(timeline.eras.length >= 2 && timeline.eras.length <= 6)) {
      errors.push('A domain timeline needs timeline.eras with 2..6 era entries');
    } else {
      let prevEnd = null;
      for (const era of timeline.eras) {
        const sy = era.start_year;
        const ey = era.end_year;
        if (!Number.isInteger(sy) || !Number.isInteger(ey) || sy >= ey) errors.push(`Invalid era year range in ${pyRepr(era.id)}: ${pyRepr(sy)}..${pyRepr(ey)}`);
        if (prevEnd !== null && sy < prevEnd) errors.push(`Overlapping era start_year in ${pyRepr(era.id)}: ${pyRepr(sy)} < ${pyRepr(prevEnd)}`);
        prevEnd = ey;
      }
    }
  }
  const hasTimeline = timeline !== undefined && timeline !== null;

  const regions = data.regions;
  if (!(regions.length >= 2 && regions.length <= 6)) errors.push(`regions count must be 2..6, got ${regions.length}`);
  const regionIds = new Set();
  for (const r of regions) {
    const rid = r.id;
    if (!rid || regionIds.has(rid)) errors.push(`Invalid or duplicate region id: ${pyRepr(rid)}`);
    regionIds.add(rid);
  }

  const figureIds = new Set();
  for (const f of data.figures || []) {
    const fid = f.id;
    if (!fid || figureIds.has(fid)) errors.push(`Invalid or duplicate figure id: ${pyRepr(fid)}`);
    figureIds.add(fid);
    const portrait = f.portrait;
    if (typeof portrait === 'string' && portrait.startsWith('data:')) {
      if (!PORTRAIT_DATA_URI.test(portrait)) errors.push(`Figure ${pyRepr(fid)}: embedded portrait must be a base64 JPEG, PNG or WebP data URI`);
      else if (portrait.length > MAX_PORTRAIT_CHARS) errors.push(`Figure ${pyRepr(fid)}: embedded portrait is ${Math.floor(portrait.length / 1024)} KB, limit ${MAX_PORTRAIT_CHARS / 1024} KB`);
      if (!('portrait_credit' in f)) errors.push(`Figure ${pyRepr(fid)}: embedded portrait needs portrait_credit (license and source_url)`);
    }
    if ('portrait_credit' in f && !portrait) errors.push(`Figure ${pyRepr(fid)}: portrait_credit without a portrait`);
  }

  const nodeIds = new Set();
  for (const n of data.nodes) {
    const nid = n.id;
    if (!nid || nodeIds.has(nid)) errors.push(`Invalid or duplicate node id: ${pyRepr(nid)}`);
    nodeIds.add(nid);
    if (!has(regionIds, n.region_id)) errors.push(`Node ${pyRepr(nid)} references unknown region_id ${pyRepr(n.region_id)}`);
    if (hasTimeline && !Number.isInteger(n.year)) errors.push(`Domain node ${pyRepr(nid)} missing integer year (required when the atlas has a timeline)`);
    for (const fid of n.figure_ids || []) if (!has(figureIds, fid)) errors.push(`Node ${pyRepr(nid)} references unknown figure_id ${pyRepr(fid)}`);
  }

  data.edges.forEach((e, i) => {
    if (!has(nodeIds, e.from)) errors.push(`Edge[${i}] unknown from=${pyRepr(e.from)}`);
    if (!has(nodeIds, e.to)) errors.push(`Edge[${i}] unknown to=${pyRepr(e.to)}`);
    if (e.strength !== 'strong' && e.strength !== 'weak') errors.push(`Edge[${i}] invalid strength=${pyRepr(e.strength)} (expected 'strong' or 'weak')`);
    if (!e.relation) errors.push(`Edge[${i}] missing relation description`);
  });

  const seenPairs = new Set();
  for (const e of data.edges) {
    const pair = [e.from, e.to];
    const key = JSON.stringify(pair);
    if (pair[0] === pair[1]) errors.push(`Edge ${tuple(pair)} links a node to itself`);
    else if (seenPairs.has(key)) errors.push(`Duplicate edge ${tuple(pair)}`);
    seenPairs.add(key);
  }
  const linked = new Set(data.edges.flatMap((e) => [e.from, e.to]));
  for (const nid of [...nodeIds].filter((x) => !linked.has(x)).sort(pySort)) errors.push(`Node ${pyRepr(nid)} has no edges`);

  const validKinds = new Set(['book', 'paper', 'essay', 'report', 'article']);
  const chapIds = new Set();
  const singular = collectionKey.slice(0, -1);
  for (const c of data[collectionKey]) {
    const cid = c.id;
    if (!cid || chapIds.has(cid)) errors.push(`Invalid or duplicate ${singular} id: ${pyRepr(cid)}`);
    chapIds.add(cid);
    if (collectionKey === 'readings') {
      const kind = c.kind;
      if (kind !== undefined && kind !== null && !validKinds.has(kind)) errors.push(`Reading ${pyRepr(cid)} has invalid kind=${pyRepr(kind)}`);
      const url = c.url;
      if (url !== undefined && url !== null && !(typeof url === 'string' && (url.startsWith('https://') || url.startsWith('http://')))) {
        errors.push(`Reading ${pyRepr(cid)} has invalid url=${pyRepr(url)} (must start with http:// or https://)`);
      }
    }
    const prim = new Set(c.primary_node_ids || []);
    const ref = new Set(c.referenced_node_ids || []);
    // Python iterates a set union in hash order; sort so the output is stable (the parity test compares sorted lists).
    for (const nid of [...new Set([...prim, ...ref])]) if (!has(nodeIds, nid)) errors.push(`${title(singular)} ${pyRepr(cid)} references unknown node id ${pyRepr(nid)}`);
    const overlap = [...prim].filter((x) => ref.has(x));
    if (overlap.length) errors.push(`${title(singular)} ${pyRepr(cid)} has nodes in both primary and referenced: ${pyRepr(overlap.sort(pySort))}`);
  }

  if (collectionKey === 'chapters') {
    const primaryAnywhere = new Set(data.chapters.flatMap((c) => c.primary_node_ids || []));
    for (const nid of [...nodeIds].filter((x) => !primaryAnywhere.has(x)).sort(pySort)) errors.push(`Node ${pyRepr(nid)} is not primary in any chapter`);
  }

  errors.push(...layoutErrors(data.nodes));

  if (sourceDir != null) {
    const txt = fs.existsSync(sourceDir) && fs.statSync(sourceDir).isDirectory() ? fs.readdirSync(sourceDir).filter((f) => f.endsWith('.txt')).sort(pySort) : [];
    if (!txt.length) { errors.push(`Source text directory ${sourceDir} is missing or has no .txt files; excerpts were not verified`); return errors; }
    const corpus = norm(txt.map((f) => fs.readFileSync(path.join(sourceDir, f), 'utf-8')).join('\n'));
    for (const n of data.nodes) {
      const ex = n.excerpt;
      if (ex && ex.verified) {
        const q = ex.text || '';
        const parts = q.split(/…|\.\.\.|\[[^\]]+\]/).map((p) => p.trim()).filter((p) => len(p) >= 18);
        const ok = parts.length ? parts.every((p) => corpus.includes(norm(p))) : corpus.includes(norm(q));
        if (!ok) errors.push(`Node ${pyRepr(n.id)} excerpt failed verbatim verification against ${sourceDir}`);
      }
    }
  }
  return errors;
}

/** Python's default string ordering (code points), not JS's UTF-16 ordering. */
function pySort(a, b) {
  const x = [...String(a)].map((c) => c.codePointAt(0));
  const y = [...String(b)].map((c) => c.codePointAt(0));
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i] - y[i];
  return x.length - y.length;
}

/** Errors for an atlas object (schema first, then semantics without duplicates). */
export function validateData(data, sourceDir = null) {
  const schemaErrs = [];
  const schemaPath = SCHEMA_CANDIDATES.find((p) => fs.existsSync(p));
  if (!schemaPath) schemaErrs.push('atlas.schema.json not found next to the validator or in ../schema/');
  else schemaErrors(data, JSON.parse(fs.readFileSync(schemaPath, 'utf-8')), '$', schemaErrs);
  const errs = checkSemantics(data, sourceDir);
  return [...schemaErrs, ...errs.filter((e) => !schemaErrs.includes(e))];
}

/** validate_atlas.py's command-line output for an atlas file: { valid, out }. */
export function validateFile(atlasPath, sourceDir = null) {
  const data = JSON.parse(fs.readFileSync(atlasPath, 'utf-8'));
  const errs = validateData(data, sourceDir);
  if (errs.length) return { valid: false, out: `VALIDATION FAILED (${errs.length} error(s)):\n${errs.map((e) => `  - ${e}`).join('\n')}\n` };
  const mode = data.meta.mode ?? 'source';
  const col = mode === 'domain' && 'readings' in data ? 'readings' : 'chapters';
  const exCnt = data.nodes.filter((n) => n.excerpt).length;
  let out = `VALID Tabula v1.0 Atlas (${mode}): ${data.meta.title} — ${data.regions.length} regions, ${data.nodes.length} nodes (${exCnt} excerpts), ${data.edges.length} edges, ${data[col].length} ${col}, ${(data.figures || []).length} figures\n`;
  const verified = data.nodes.filter((n) => n.excerpt && n.excerpt.verified).length;
  if (verified && sourceDir != null) out += `  ${verified} verified excerpt(s) matched verbatim against ${sourceDir}\n`;
  else if (verified) out += `  ${verified} excerpt(s) marked verified were NOT checked: pass the source text directory as the second argument\n`;
  return { valid: true, out };
}
