// Dependency-free reader for .pipeline.yml (a small YAML subset: scalars,
// nested maps by indentation, "- item" lists, inline [a, b] lists, # comments).
// CLI: node .github/scripts/pipeline-config.cjs [key.path]   (prints JSON or a scalar)
// Tests: node --test .github/scripts/pipeline-config.test.cjs

function scalar(raw) {
  const s = raw.trim();
  if (s === '' || s === '~' || s === 'null') return '';
  if (s === '[]') return [];
  if (s[0] === '[' && s.endsWith(']')) return s.slice(1, -1).split(',').map((x) => scalar(x)).filter((x) => x !== '');
  if ((s[0] === '"' && s.endsWith('"')) || (s[0] === "'" && s.endsWith("'"))) return s.slice(1, -1);
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(s) && !/^\d+\.\d+\.\d+/.test(s)) return Number(s);
  return s;
}

// Strip a trailing " # comment" that is not inside quotes.
function stripComment(line) {
  let q = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === q) q = null; }
    else if (c === '"' || c === "'") q = c;
    else if (c === '#' && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i);
  }
  return line;
}

function parse(text) {
  const lines = text.split('\n').map(stripComment).filter((l) => l.trim() !== '')
    .map((l) => ({ indent: l.match(/^ */)[0].length, text: l.trim() }));
  let i = 0;
  function block(indent) {
    if (lines[i] && lines[i].text.startsWith('- ')) {
      const list = [];
      while (i < lines.length && lines[i].indent === indent && lines[i].text.startsWith('- ')) {
        list.push(scalar(lines[i].text.slice(2)));
        i++;
      }
      return list;
    }
    const map = {};
    while (i < lines.length && lines[i].indent === indent) {
      const m = /^([^:]+?):(?:\s+(.*))?$/.exec(lines[i].text);
      if (!m) throw new Error(`.pipeline.yml: cannot read line "${lines[i].text}"`);
      i++;
      if (m[2] !== undefined && m[2] !== '') map[m[1]] = scalar(m[2]);
      else if (i < lines.length && lines[i].indent > indent) map[m[1]] = block(lines[i].indent);
      else map[m[1]] = '';
    }
    if (i < lines.length && lines[i].indent > indent) throw new Error(`.pipeline.yml: unexpected indent at "${lines[i].text}"`);
    return map;
  }
  return lines.length ? block(lines[0].indent) : {};
}

const DEFAULTS = {
  default_branch: 'dev', release_branch: 'main', soak_hours: 48,
  verify: {}, preview: 'none', ui_globs: [],
  risk: { high: [], server: [], low: [], max_lines: 200, max_files: 15 },
  release: {}, modules: {},
};

function withDefaults(cfg) {
  return {
    ...DEFAULTS, ...cfg,
    risk: { ...DEFAULTS.risk, ...(cfg.risk || {}) },
    verify: { ...(cfg.verify || {}) }, release: { ...(cfg.release || {}) }, modules: { ...(cfg.modules || {}) },
  };
}

function load(path = '.pipeline.yml') {
  return withDefaults(parse(require('node:fs').readFileSync(path, 'utf8')));
}

if (require.main === module) {
  try {
    let v = load();
    for (const k of (process.argv[2] || '').split('.').filter(Boolean)) v = v?.[k];
    console.log(typeof v === 'object' ? JSON.stringify(v) : (v ?? ''));
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}

module.exports = { parse, load, withDefaults };
