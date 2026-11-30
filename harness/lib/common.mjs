// Paths and the final lay-out-and-validate step, shared by the source pipeline (pipeline.mjs) and
// the domain pipeline (domain.mjs). Everything here is JS: the desktop app needs no Python. The
// skill keeps its Python scripts; tests/parity.test.mjs holds the two in step.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { layoutAtlas } from './layout.mjs';
import { validateFile } from './validate.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..', '..');
// The skill's reference files (format rules, domain rules) are read from here.
export const SKILL_DIR = path.join(ROOT, 'plugins', 'tabula', 'skills', 'tabula-atlas');

/**
 * Lay out and validate `<workDir>/atlas.json` in place, as layout_atlas.py --all and
 * validate_atlas.py would. Returns { atlas, valid, validateOut, layoutOut }.
 */
export function layoutAndValidate({ workDir, sourceDir = null }) {
  const atlasPath = path.join(workDir, 'atlas.json');
  const data = JSON.parse(fs.readFileSync(atlasPath, 'utf-8'));
  const warnings = layoutAtlas(data, { all: true });
  fs.writeFileSync(atlasPath, `${JSON.stringify(data, null, 2)}\n`);
  const layoutOut = [`Laid out ${data.nodes.length} nodes across ${data.regions.length} region bands -> ${atlasPath}`, ...warnings.map((w) => `  warning: ${w}`)].join('\n');
  const { valid, out: validateOut } = validateFile(atlasPath, sourceDir);
  fs.writeFileSync(path.join(workDir, 'validate.txt'), `${layoutOut}\n${validateOut}`);
  return { atlas: data, valid, validateOut, layoutOut };
}
