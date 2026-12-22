// A small offline checker for database.rules.json (no Firebase needed).
// It follows the Realtime Database rules: .write and .read cascade down, .validate does not.
import fs from 'node:fs';

const RULES = JSON.parse(fs.readFileSync(new URL('../database.rules.json', import.meta.url), 'utf8')).rules;
String.prototype.matches ??= function (re) { return re.test(this); }; // rules use str.matches(/re/)

const getAt = (tree, path) => {
  let v = tree;
  for (const k of path) {
    if (v === null || typeof v !== 'object') return null;
    v = v[k] ?? null;
  }
  return v ?? null;
};

function setAt(tree, path, value) {
  if (!path.length) return value;
  const root = structuredClone(tree) ?? {};
  let node = root;
  const trail = [];
  for (const k of path.slice(0, -1)) {
    if (node[k] === null || typeof node[k] !== 'object') node[k] = {};
    trail.push([node, k]);
    node = node[k];
  }
  const last = path.at(-1);
  if (value === null) delete node[last]; else node[last] = structuredClone(value);
  for (const [parent, k] of trail.reverse()) if (!Object.keys(parent[k]).length) delete parent[k]; // empty objects do not exist
  return root;
}

class Snap {
  constructor(tree, path) { this.tree = tree; this.path = path; }
  val() { return getAt(this.tree, this.path); }
  exists() { return this.val() !== null; }
  child(p) { return new Snap(this.tree, [...this.path, ...String(p).split('/').filter(Boolean)]); }
  parent() { return new Snap(this.tree, this.path.slice(0, -1)); }
  hasChild(p) { return this.child(p).exists(); }
  hasChildren(keys) {
    const v = this.val();
    if (v === null || typeof v !== 'object') return false;
    return keys ? keys.every(k => v[k] != null) : Object.keys(v).length > 0;
  }
  numChildren() { const v = this.val(); return v && typeof v === 'object' ? Object.keys(v).length : 0; }
  isString() { return typeof this.val() === 'string'; }
  isNumber() { return typeof this.val() === 'number'; }
  isBoolean() { return typeof this.val() === 'boolean'; }
}

function run(expr, { oldTree, newTree, loc, vars, auth, now }) {
  if (typeof expr === 'boolean') return expr;
  const names = ['root', 'data', 'newData', 'auth', 'now', ...Object.keys(vars)];
  try {
    const fn = new Function(...names, `return (${expr});`);
    return fn(new Snap(oldTree, []), new Snap(oldTree, loc), new Snap(newTree, loc), auth, now, ...Object.values(vars)) === true;
  } catch { return false; } // a rule that throws is false
}

const isKey = k => !k.startsWith('.');
function ruleChild(node, key) {
  if (isKey(key) && node[key] && typeof node[key] === 'object') return [node[key], {}];
  const wild = Object.keys(node).find(k => k.startsWith('$'));
  return wild ? [node[wild], { [wild]: key }] : null;
}

// Rule nodes from the root down to the deepest rule that exists for this path
function chain(path) {
  const levels = [{ node: RULES, vars: {}, loc: [] }];
  for (const key of path) {
    const last = levels.at(-1);
    const next = ruleChild(last.node, key);
    if (!next) break;
    levels.push({ node: next[0], vars: { ...last.vars, ...next[1] }, loc: [...last.loc, key] });
  }
  return levels;
}

export class SimDb {
  constructor(tree = {}) { this.tree = tree; }

  canRead(auth, path) {
    const p = path.split('/').filter(Boolean);
    return chain(p).some(l => l.node['.read'] !== undefined &&
      run(l.node['.read'], { oldTree: this.tree, newTree: this.tree, loc: l.loc, vars: l.vars, auth, now: 0 }));
  }

  // updates: { 'full/path': value }. Like the SDK, all paths are applied together, then each one is checked.
  update(auth, updates, now = 1000) {
    const paths = Object.keys(updates).map(k => k.split('/').filter(Boolean));
    let next = this.tree;
    paths.forEach((p, i) => { next = setAt(next, p, updates[Object.keys(updates)[i]]); });
    for (const path of paths) {
      const levels = chain(path);
      const ctx = l => ({ oldTree: this.tree, newTree: next, loc: l.loc, vars: l.vars, auth, now });
      const write = levels.some(l => l.node['.write'] !== undefined && run(l.node['.write'], ctx(l)));
      if (!write) return { ok: false, why: `write denied at ${path.join('/')}` };
      for (const l of levels) { // validate: every level on the way down must pass
        if (getAt(next, l.loc) !== null && l.node['.validate'] !== undefined && !run(l.node['.validate'], ctx(l))) {
          return { ok: false, why: `validate failed at ${l.loc.join('/')}` };
        }
      }
      const deep = levels.at(-1);
      const walk = (node, vars, loc) => {
        const value = getAt(next, loc);
        if (value === null || typeof value !== 'object') return '';
        for (const key of Object.keys(value)) {
          const rc = ruleChild(node, key);
          if (!rc) continue;
          const l = { node: rc[0], vars: { ...vars, ...rc[1] }, loc: [...loc, key] };
          if (l.node['.validate'] !== undefined && !run(l.node['.validate'], ctx(l))) return l.loc.join('/');
          const bad = walk(l.node, l.vars, l.loc);
          if (bad) return bad;
        }
        return '';
      };
      if (deep.loc.length === path.length) {
        const bad = walk(deep.node, deep.vars, deep.loc);
        if (bad) return { ok: false, why: `validate failed at ${bad}` };
      }
    }
    this.tree = next;
    return { ok: true };
  }

  set(auth, path, value, now) { return this.update(auth, { [path]: value }, now); }
  get(path) { return getAt(this.tree, path.split('/').filter(Boolean)); }
}
