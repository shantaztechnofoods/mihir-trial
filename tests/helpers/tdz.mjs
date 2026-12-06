// TDZ finder for tests/chaukidar.test.mjs check 9 (2026-12-06).
//
// A `const`/`let` is in its "temporal dead zone" until its declaration line has
// run. Reading it earlier throws `ReferenceError: Cannot access 'X' before
// initialization`. In a React component the body runs top to bottom on every
// render, so a `const canDo = ...` declared BELOW a useMemo / useCallback deps
// array / plain expression that reads canDo crashes the whole app at login.
//
// This walks each body that runs straight through — the module top level and
// the body of every top-level function (components, hooks) — and reports a
// read of a same-body `const`/`let`/`class` binding that runs BEFORE its
// declaration statement. Code that runs later is skipped: event handlers,
// useCallback / useEffect callbacks, any function that is only defined. Code
// that runs during the statement is followed: useMemo / useState / useReducer
// initialisers, array callbacks (.map/.filter/...), IIFEs, and calls to a local
// function declared in the same body (its body is followed transitively).
import { parse } from "@babel/parser";

const SKIP_KEYS = new Set(["type", "start", "end", "loc", "range", "extra", "leadingComments", "trailingComments", "innerComments"]);
const SYNC_ARRAY = new Set(["map", "filter", "reduce", "reduceRight", "some", "every", "find", "findIndex", "findLast", "findLastIndex", "forEach", "flatMap", "sort", "toSorted"]);
// hook name -> index of the argument React calls during render
const SYNC_HOOK_ARG = { useMemo: 0, useState: 0, useReducer: 2 };

const isFn = (n) => n && (n.type === "ArrowFunctionExpression" || n.type === "FunctionExpression" || n.type === "FunctionDeclaration");

function patternNames(p, out = []) {
  if (!p) return out;
  switch (p.type) {
    case "Identifier": out.push(p.name); break;
    case "ObjectPattern": p.properties.forEach((x) => patternNames(x.type === "RestElement" ? x.argument : x.value, out)); break;
    case "ArrayPattern": p.elements.forEach((x) => patternNames(x, out)); break;
    case "AssignmentPattern": patternNames(p.left, out); break;
    case "RestElement": patternNames(p.argument, out); break;
    default: break;
  }
  return out;
}

// Every name a function binds anywhere inside itself (params + declarations).
// Over-approximate on purpose: a name the function binds is never reported.
function boundInside(fn) {
  const names = new Set();
  fn.params.forEach((p) => patternNames(p, []).forEach((n) => names.add(n)));
  if (fn.type !== "ArrowFunctionExpression" && fn.id) names.add(fn.id.name);
  const visit = (n) => {
    if (!n || typeof n.type !== "string") return;
    if (n.type === "VariableDeclarator") patternNames(n.id).forEach((x) => names.add(x));
    if ((n.type === "FunctionDeclaration" || n.type === "ClassDeclaration") && n.id) names.add(n.id.name);
    if (n.type === "CatchClause" && n.param) patternNames(n.param).forEach((x) => names.add(x));
    if (isFn(n) && n !== fn) n.params.forEach((p) => patternNames(p).forEach((x) => names.add(x)));
    for (const k of Object.keys(n)) {
      if (SKIP_KEYS.has(k)) continue;
      const v = n[k];
      if (Array.isArray(v)) v.forEach(visit); else if (v && typeof v.type === "string") visit(v);
    }
  };
  visit(fn.body);
  return names;
}

// Collect identifier reads in `node`. deep=false: functions are skipped unless
// they run synchronously here; deep=true: every nested function is followed.
// calls receives the names of identifiers that are CALLED (or handed to a sync
// array method) eagerly, for the transitive step.
function collect(node, { deep, refs, calls, shadow }) {
  const walk = (n, sh) => {
    if (!n || typeof n.type !== "string") return;
    switch (n.type) {
      case "Identifier":
        if (!sh.has(n.name)) refs.push({ name: n.name, start: n.start });
        return;
      case "JSXIdentifier":
        if (/^[A-Z]/.test(n.name) && !sh.has(n.name)) refs.push({ name: n.name, start: n.start });
        return;
      case "MemberExpression":
      case "OptionalMemberExpression":
        walk(n.object, sh);
        if (n.computed) walk(n.property, sh);
        return;
      case "JSXMemberExpression":
        walk(n.object, sh);
        return;
      case "JSXAttribute":
        walk(n.value, sh);
        return;
      case "ObjectProperty":
        if (n.computed) walk(n.key, sh);
        walk(n.value, sh);
        return;
      case "ObjectMethod":
      case "ClassMethod":
      case "ClassPrivateMethod":
        if (n.computed) walk(n.key, sh);
        if (deep) walkFn(n, sh);
        return;
      case "BlockStatement":
      case "StaticBlock": {
        // names declared in a nested block shadow the outer body's bindings
        const inner = new Set(sh);
        for (const b of n.body) {
          if (b.type === "VariableDeclaration") b.declarations.forEach((d) => patternNames(d.id).forEach((x) => inner.add(x)));
          if ((b.type === "FunctionDeclaration" || b.type === "ClassDeclaration") && b.id) inner.add(b.id.name);
        }
        n.body.forEach((x) => walk(x, inner));
        return;
      }
      case "ForStatement":
      case "ForOfStatement":
      case "ForInStatement": {
        const inner = new Set(sh);
        const decl = n.init || n.left;
        if (decl && decl.type === "VariableDeclaration") decl.declarations.forEach((d) => patternNames(d.id).forEach((x) => inner.add(x)));
        for (const k of ["init", "test", "update", "left", "right", "body"]) walk(n[k], inner);
        return;
      }
      case "CatchClause": {
        const inner = new Set(sh);
        patternNames(n.param).forEach((x) => inner.add(x));
        walk(n.body, inner);
        return;
      }
      case "LabeledStatement":
        walk(n.body, sh);
        return;
      case "BreakStatement":
      case "ContinueStatement":
        return;
      case "ArrowFunctionExpression":
      case "FunctionExpression":
      case "FunctionDeclaration":
        if (deep) walkFn(n, sh);
        return;
      case "CallExpression":
      case "OptionalCallExpression":
      case "NewExpression": {
        const c = n.callee;
        walk(c, sh);
        if (c.type === "Identifier" && !sh.has(c.name)) calls.push({ name: c.name, start: c.start });
        if (isFn(c)) walkFn(c, sh);                                    // IIFE
        const hookArg = c.type === "Identifier" ? SYNC_HOOK_ARG[c.name] : undefined;
        const arrayCb = (c.type === "MemberExpression" || c.type === "OptionalMemberExpression") && !c.computed && SYNC_ARRAY.has(c.property.name);
        n.arguments.forEach((a, i) => {
          if (isFn(a) && (i === hookArg || arrayCb)) walkFn(a, sh);
          else {
            if (arrayCb && a.type === "Identifier" && !sh.has(a.name)) calls.push({ name: a.name, start: a.start });
            walk(a, sh);
          }
        });
        return;
      }
      default:
        for (const k of Object.keys(n)) {
          if (SKIP_KEYS.has(k)) continue;
          const v = n[k];
          if (Array.isArray(v)) v.forEach((x) => walk(x, sh)); else if (v && typeof v.type === "string") walk(v, sh);
        }
    }
  };
  const walkFn = (fn, sh) => {
    const inner = new Set([...sh, ...boundInside(fn)]);
    fn.params.forEach((p) => walkPatternDefaults(p, inner));
    walk(fn.body, inner);
  };
  const walkPatternDefaults = (p, sh) => {
    if (!p) return;
    if (p.type === "AssignmentPattern") { walk(p.right, sh); walkPatternDefaults(p.left, sh); }
    else if (p.type === "ObjectPattern") p.properties.forEach((x) => { if (x.computed) walk(x.key, sh); walkPatternDefaults(x.type === "RestElement" ? x.argument : x.value, sh); });
    else if (p.type === "ArrayPattern") p.elements.forEach((x) => walkPatternDefaults(x, sh));
  };
  walk(node, shadow);
}

// Is this top-level node a function whose body we should check?
function fnOfDecl(stmt) {
  const s = stmt.type === "ExportNamedDeclaration" || stmt.type === "ExportDefaultDeclaration" ? stmt.declaration : stmt;
  if (!s) return [];
  if (s.type === "FunctionDeclaration" || isFn(s)) return [s];
  if (s.type === "VariableDeclaration") {
    const out = [];
    for (const d of s.declarations) {
      let init = d.init;
      // memo(function X() {}), forwardRef((p, ref) => {}), React.memo(...)
      while (init && (init.type === "CallExpression") && init.arguments.length && !isFn(init)) init = init.arguments[0];
      if (isFn(init) && init.body.type === "BlockStatement") out.push(init);
    }
    return out;
  }
  return [];
}

// Statements of one straight-line body -> TDZ hits.
function checkBody(stmts, src, file, owner) {
  const declAt = new Map();   // name -> statement index (const/let/class only: TDZ bindings)
  const localFns = new Map(); // name -> function node (deep refs followed when called eagerly)
  stmts.forEach((st, i) => {
    const s = st.type === "ExportNamedDeclaration" || st.type === "ExportDefaultDeclaration" ? (st.declaration || st) : st;
    if (s.type === "VariableDeclaration" && s.kind !== "var") {
      for (const d of s.declarations) {
        for (const n of patternNames(d.id)) if (!declAt.has(n)) declAt.set(n, i);
        let init = d.init;
        // const f = useCallback(() => ...)  /  const f = () => ...
        if (init && init.type === "CallExpression" && init.callee.type === "Identifier" && init.callee.name === "useCallback") init = init.arguments[0];
        if (d.id.type === "Identifier" && isFn(init)) localFns.set(d.id.name, init);
      }
    }
    if (s.type === "ClassDeclaration" && s.id) declAt.set(s.id.name, i);
    if (s.type === "FunctionDeclaration" && s.id) localFns.set(s.id.name, s);
  });
  const deepCache = new Map();
  const deepRefs = (name) => {
    if (!deepCache.has(name)) {
      deepCache.set(name, { refs: [], calls: [] });
      const refs = [], calls = [];
      const fn = localFns.get(name);
      collect(fn.body, { deep: true, refs, calls, shadow: boundInside(fn) });
      deepCache.set(name, { refs, calls });
    }
    return deepCache.get(name);
  };
  const hits = [];
  stmts.forEach((st, i) => {
    if (st.type === "FunctionDeclaration" || (st.type === "ExportNamedDeclaration" && st.declaration?.type === "FunctionDeclaration")) return; // hoisted, runs only when called
    if (st.type === "ImportDeclaration") return;
    const refs = [], calls = [];
    collect(st, { deep: false, refs, calls, shadow: new Set() });
    const seen = new Set();
    const queue = calls.map((c) => c.name).filter((n) => localFns.has(n));
    while (queue.length) {
      const f = queue.shift();
      if (seen.has(f)) continue;
      seen.add(f);
      const d = deepRefs(f);
      for (const r of d.refs) refs.push({ name: r.name, start: st.start, via: f });
      // follow only functions it CALLS (requestAnimationFrame(frame) hands frame on, it does not run it)
      for (const c of d.calls) if (localFns.has(c.name)) queue.push(c.name);
    }
    for (const r of refs) {
      const j = declAt.get(r.name);
      if (j === undefined || j < i) continue;
      if (j === i) {
        // same statement: only a read inside its own initialiser is a TDZ (const a = a + 1)
        const s = st.type === "ExportNamedDeclaration" ? st.declaration : st;
        if (s.type !== "VariableDeclaration") continue;
        const d = s.declarations.find((x) => patternNames(x.id).includes(r.name));
        if (!d || !d.init || r.start < d.init.start || r.start > d.init.end) continue;
      }
      const line = src.slice(0, r.start).split("\n").length;
      const declLine = stmts[j].loc.start.line;
      hits.push({ file, line, key: `${owner}:${r.name}`, text: `${r.name} read at line ${line}${r.via ? ` (via ${r.via}())` : ""} before its declaration at line ${declLine}` });
    }
  });
  return hits;
}

export function tdzHits(src, file = "<src>") {
  const ast = parse(src, { sourceType: "module", plugins: ["jsx"], errorRecovery: false });
  const body = ast.program.body;
  const hits = checkBody(body, src, file, "(module)");
  for (const st of body) {
    for (const fn of fnOfDecl(st)) {
      if (fn.body.type !== "BlockStatement") continue;
      const name = fn.id?.name || (st.declaration || st).declarations?.[0]?.id?.name || "(default)";
      hits.push(...checkBody(fn.body.body, src, file, name));
    }
  }
  // one hit per file::key (the first read)
  const seen = new Set();
  return hits.filter((h) => !seen.has(`${h.file}::${h.key}`) && seen.add(`${h.file}::${h.key}`));
}
