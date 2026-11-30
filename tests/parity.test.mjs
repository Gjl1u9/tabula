// The desktop app runs JS ports of the skill's Python scripts (harness/lib/epub.mjs, layout.mjs,
// validate.mjs). These tests run both on the same inputs and require the same results, so a change
// to one side that is not made on the other fails here. They need python3 (the skill's runtime).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { layoutAtlas } from '../harness/lib/layout.mjs';
import { validateData, pyRepr } from '../harness/lib/validate.mjs';
import { extractEpub } from '../harness/lib/epub.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPTS = path.join(ROOT, 'plugins', 'tabula', 'skills', 'tabula-atlas', 'scripts');
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const examples = fs.readdirSync(path.join(ROOT, 'examples')).map((d) => path.join(ROOT, 'examples', d, 'atlas.json')).filter((f) => fs.existsSync(f));

function pyValidate(data, sourceDir = null) {
  const file = path.join(tmp('pv-'), 'atlas.json');
  fs.writeFileSync(file, JSON.stringify(data));
  const code = 'import sys,json;from pathlib import Path;sys.path.insert(0,sys.argv[1]);import validate_atlas as v;' +
    'print(json.dumps(v.validate_atlas(Path(sys.argv[2]), Path(sys.argv[3]) if len(sys.argv)>3 else None)))';
  return JSON.parse(execFileSync('python3', ['-c', code, SCRIPTS, file, ...(sourceDir ? [sourceDir] : [])], { encoding: 'utf-8' }));
}

test('pyRepr matches Python repr for the values messages print', () => {
  assert.equal(pyRepr("it's"), '"it\'s"');
  assert.equal(pyRepr('x'), "'x'");
  assert.equal(pyRepr(null), 'None');
  assert.equal(pyRepr([1, 'a']), "[1, 'a']");
});

test('layout: same coordinates and warnings as layout_atlas.py', () => {
  for (const f of examples) {
    const data = JSON.parse(fs.readFileSync(f, 'utf-8'));
    for (const variant of [data, { ...structuredClone(data), timeline: undefined, nodes: data.nodes.map(({ year, year_end, ...n }) => n) }]) {
      if (variant.meta.mode !== 'domain' && variant !== data) continue; // the concepts variant is for domain atlases
      const file = path.join(tmp('pl-'), 'atlas.json');
      fs.writeFileSync(file, JSON.stringify(variant));
      const out = execFileSync('python3', [path.join(SCRIPTS, 'layout_atlas.py'), file, '--all'], { encoding: 'utf-8' });
      const py = JSON.parse(fs.readFileSync(file, 'utf-8'));
      const js = structuredClone(variant);
      const warnings = layoutAtlas(js, { all: true });
      assert.deepEqual(js.nodes.map((n) => n.coords), py.nodes.map((n) => n.coords), path.basename(path.dirname(f)));
      assert.deepEqual(warnings, out.split('\n').filter((l) => l.startsWith('  warning: ')).map((l) => l.slice(11)));
    }
  }
});

test('validate: same errors as validate_atlas.py, valid and broken atlases alike', () => {
  const base = JSON.parse(fs.readFileSync(path.join(ROOT, 'examples', 'what-is-real', 'atlas.json'), 'utf-8'));
  const domain = JSON.parse(fs.readFileSync(path.join(ROOT, 'examples', 'economics', 'atlas.json'), 'utf-8'));
  const mutate = (src, fn) => { const d = structuredClone(src); fn(d); return d; };
  const cases = [
    base, domain,
    mutate(base, (d) => { d.schema_version = '2.0'; }),
    mutate(base, (d) => { delete d.edges; }),
    mutate(base, (d) => { d.meta.extra = 1; d.meta.mode = 'other'; }),
    mutate(base, (d) => { d.nodes[1].id = d.nodes[0].id; d.nodes[2].region_id = 'nowhere'; d.nodes[3].figure_ids = ['ghost']; }),
    mutate(base, (d) => { d.edges.push({ from: d.nodes[0].id, to: d.nodes[0].id, strength: 'medium', relation: '' }); d.edges.push({ ...d.edges[0] }); d.edges.push({ from: 'x', to: d.nodes[1].id, strength: 'weak', relation: 'r' }); }),
    mutate(base, (d) => { d.edges = d.edges.filter((e) => e.from !== d.nodes[0].id && e.to !== d.nodes[0].id); }),
    mutate(base, (d) => { d.chapters[0].referenced_node_ids = [...d.chapters[0].primary_node_ids, 'nope']; d.chapters[1].primary_node_ids = []; }),
    mutate(base, (d) => { d.nodes[0].coords = [10, 10]; d.nodes[1].coords = [252, 735]; d.nodes[2].coords = [300, 1000]; d.nodes[3].coords = [...d.nodes[4].coords]; }),
    mutate(base, (d) => { d.regions = d.regions.slice(0, 1); }),
    mutate(base, (d) => { d.figures[0].portrait = 'data:image/gif;base64,AAAA'; d.figures[1].portrait_credit = { license: 'CC0', source_url: 'https://x' }; }),
    mutate(base, (d) => { d.nodes[0].title = ''; d.nodes[1].order = -1; d.nodes[2].figure_ids = 'not-a-list'; }),
    mutate(domain, (d) => { d.timeline.eras[1].start_year = d.timeline.eras[0].start_year; d.nodes[0].year = '1776'; }),
    mutate(domain, (d) => { d.timeline.eras = d.timeline.eras.slice(0, 1); delete d.nodes[0].year; }),
    mutate(domain, (d) => { d.readings[0].kind = 'blog'; d.readings[1].url = 'ftp://x'; }),
    mutate(domain, (d) => { delete d.timeline; for (const n of d.nodes) delete n.year; }),
  ];
  for (const [i, data] of cases.entries()) assert.deepEqual(validateData(data).sort(), pyValidate(data).sort(), `case ${i}`);
});

test('validate: excerpt verification against a source directory', () => {
  const base = JSON.parse(fs.readFileSync(path.join(ROOT, 'examples', 'what-is-real', 'atlas.json'), 'utf-8'));
  const dir = tmp('src-');
  fs.writeFileSync(path.join(dir, '001-a.txt'), 'The measurement problem is “not solved” by any of these interpretations, he wrote.\n');
  const d = structuredClone(base);
  d.nodes[0].excerpt = { text: 'The measurement problem is "not solved" by any … of these interpretations', verified: true };
  d.nodes[1].excerpt = { text: 'A sentence that never appears anywhere in the source text', verified: true };
  assert.deepEqual(validateData(d, dir).sort(), pyValidate(d, dir).sort());
  const empty = tmp('empty-');
  assert.deepEqual(validateData(d, empty).sort(), pyValidate(d, empty).sort(), 'missing source text');
});

// A small EPUB with the cases the extractor handles: nav TOC, a dropped part-title page whose
// label carries over, footnote superscripts, image alt text, entities, nested folders, a non-linear
// spine item, and a document titled only by its heading.
function buildEpub(file, { nav = true } = {}) {
  const xhtml = (title, body) => `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>${title}</title><style>p{}</style></head><body>${body}</body></html>`;
  const files = {
    'mimetype': 'application/epub+zip',
    'META-INF/container.xml': '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    'OEBPS/content.opf': `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Test &amp; Book</dc:title><dc:creator>Ann Author</dc:creator><dc:language>en</dc:language></metadata><manifest>
      <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
      <item id="part" href="text/part1.xhtml" media-type="application/xhtml+xml"/><item id="c1" href="text/ch%201.xhtml" media-type="application/xhtml+xml"/>
      <item id="c2" href="text/ch2.xhtml" media-type="application/xhtml+xml"/><item id="notes" href="text/notes.xhtml" media-type="application/xhtml+xml"/>
      <item id="css" href="s.css" media-type="text/css"/></manifest><spine toc="ncx"><itemref idref="part"/><itemref idref="c1"/><itemref idref="c2"/><itemref idref="notes" linear="no"/></spine></package>`,
    'OEBPS/toc.ncx': '<?xml version="1.0"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/"><navMap><navPoint id="p1"><navLabel><text>Part One (NCX)</text></navLabel><content src="text/part1.xhtml"/></navPoint><navPoint id="p2"><navLabel><text>Chapter Two (NCX)</text></navLabel><content src="text/ch2.xhtml#top"/></navPoint></navMap></ncx>',
    'OEBPS/text/part1.xhtml': xhtml('Part', '<h1>Part One</h1>'),
    'OEBPS/text/ch 1.xhtml': xhtml('Ch1', '<h2>The   First Chapter</h2><p>It began&nbsp;with a claim<sup><a href="#n1">1</a></sup> that “mattered”&#8212;a lot.</p><p>Second<sup>th</sup> paragraph with an image:</p><img src="a.png" alt="A [diagram] of things"/><br/><p>Soft­hyphen and zero​width.</p><script>var x = "<p>no</p>";</script>'),
    'OEBPS/text/ch2.xhtml': xhtml('Second', '<section><h3>Untitled heading</h3><p>Enough text in this chapter to pass the forty character threshold easily.</p><table><tr><td>a</td><td>b</td></tr></table></section>'),
    'OEBPS/text/notes.xhtml': xhtml('Notes', '<p>Non-linear notes are skipped even when they are long enough to count.</p>'),
  };
  if (nav) files['OEBPS/nav.xhtml'] = xhtml('Nav', '<nav epub:type="toc"><ol><li><a href="text/part1.xhtml">Part One</a></li><li><a href="text/ch%201.xhtml">Chapter   1: Beginnings</a></li></ol></nav><nav epub:type="landmarks"><a href="text/ch2.xhtml">Landmark label</a></nav>');
  const code = 'import sys,json,zipfile;f=json.load(open(sys.argv[2]));z=zipfile.ZipFile(sys.argv[1],"w");' +
    '[z.writestr(n, d, compress_type=(zipfile.ZIP_STORED if n=="mimetype" else zipfile.ZIP_DEFLATED)) for n,d in f.items()];z.close()';
  const spec = path.join(tmp('epub-spec-'), 'files.json');
  fs.writeFileSync(spec, JSON.stringify(files));
  execFileSync('python3', ['-c', code, file, spec]);
}

test('EPUB: same section files and index.json as extract_source.py', () => {
  for (const nav of [true, false]) {
    const epub = path.join(tmp('epub-'), `book${nav ? '' : '-ncx'}.epub`);
    buildEpub(epub, { nav });
    const a = tmp('py-out-');
    const b = tmp('js-out-');
    execFileSync('python3', [path.join(SCRIPTS, 'extract_source.py'), epub, a], { stdio: 'ignore' });
    extractEpub(epub, b);
    const ia = JSON.parse(fs.readFileSync(path.join(a, 'index.json'), 'utf-8'));
    const ib = JSON.parse(fs.readFileSync(path.join(b, 'index.json'), 'utf-8'));
    assert.deepEqual(ib, ia);
    assert.ok(ia.sections.length >= 2, 'fixture yields sections');
    for (const s of ia.sections) assert.equal(fs.readFileSync(path.join(b, s.file), 'utf-8'), fs.readFileSync(path.join(a, s.file), 'utf-8'), s.file);
  }
});
