// Reads a writer's file as JavaScript, for static-check.mjs:
//
//   areaFile(source, file), mutantFile(source) answer
//     unread  [from, to) of each literal that is the catalogue's own
//             words and goes to the harness alone: the id and the
//             sentence of a call of behavior, and a todo's reason; in a
//             mutant of the fake, what it breaks and the tests and words
//             it kills
//     own     where a file of an area uses the name behavior for what is
//             not the harness's, "line:column"
//     loads   what the file loads, by import, export … from and
//             import(…): each name as written, null for one that is not
//             written out
//     calls   how many times a file of an area calls behavior or
//             behavior.todo, and declared, the id of each of those calls
//             whose id and sentence are written out
//     error   why the file does not parse
//
// A regular expression over the text cannot tell a call from the same
// words in a string, a parameter named behavior from a property, nor an
// import from the word in a sentence, so the file is parsed: with acorn,
// the parser node carries for its own REPL. Node does not offer it to
// programs; its source is taken from node's own table of built-in
// sources and run here. A node that no longer holds it stops the check,
// which stops the run.
import path from 'node:path';

let parser;
function parse(source) {
  if (!parser) {
    const module = { exports: {} };
    const text = process.binding('natives')['internal/deps/acorn/acorn/dist/acorn'];
    if (typeof text !== 'string') throw new Error(`this node (${process.version}) does not hold acorn's source where the static check takes it from (internal/deps/acorn/acorn/dist/acorn)`);
    new Function('exports', 'module', text)(module.exports, module);
    parser = module.exports;
  }
  return parser.parse(source, { ecmaVersion: 'latest', sourceType: 'module' });
}

const HARNESS = 'behavior/harness/behavior.mjs';
const ID = /^[a-z-]+\/[A-Za-z0-9-]+$/;
const isNode = (v) => v && typeof v.type === 'string';
// A string written out: a literal, or a template with nothing put in.
const written = (n) => isNode(n) && ((n.type === 'Literal' && typeof n.value === 'string') || (n.type === 'TemplateLiteral' && !n.expressions.length));
const text = (n) => (n.type === 'Literal' ? n.value : n.quasis[0].value.cooked);
const span = (n) => [n.start, n.end];

// resolved is the file of the repo that a name loaded from file stands
// for, and '' for a name that is no path from the file (node:assert).
export const resolved = (file, from) => (/^\.\.?\//.test(from) ? path.posix.join(path.posix.dirname(file), from) : '');

// nodes answers every node of ast, each with the nodes above it, nearest
// first.
function nodes(ast) {
  const out = [];
  const walk = (node, above) => {
    out.push({ node, above });
    for (const [key, value] of Object.entries(node)) {
      for (const child of Array.isArray(value) ? value : [value]) if (isNode(child)) walk(child, [{ node, key }, ...above]);
    }
  };
  walk(ast, []);
  return out;
}
const named = (all, wanted) => all.filter(({ node }) => node.type === 'Identifier' && wanted.includes(node.name));
// What a file loads: import … from, export … from and import(…).
const loading = (all) => all.filter(({ node }) => ['ImportDeclaration', 'ExportNamedDeclaration', 'ExportAllDeclaration', 'ImportExpression'].includes(node.type) && node.source).map(({ node }) => node);
const from = (load) => (written(load.source) ? text(load.source) : null);
// A name that only names a property: o.behavior, { behavior: … }.
const isProperty = ({ node, key }) => !node.computed && ((node.type === 'MemberExpression' && key === 'property') || (['Property', 'MethodDefinition', 'PropertyDefinition'].includes(node.type) && key === 'key' && !node.shorthand));
const at = (source, node) => {
  const before = source.slice(0, node.start).split('\n');
  return `${before.length}:${before.at(-1).length + 1}`;
};

// A file of an area. The name behavior is the harness's: it stands in
// an import of the harness's behavior.mjs (the file the import resolves
// to, whatever its text) under that name, as what is called
// (behavior(…), behavior.todo(…)), and as a property's name, and nowhere
// else; and the harness's behavior.mjs is loaded only by an import of
// its names, never whole. So nothing in the file gives the name another
// meaning or holds the function to change it. A call's literals go
// unread only when the call is a statement of the module itself, and its
// id is an entry of the file's area.
function readAreaFile(source, file) {
  const ast = parse(source);
  const all = nodes(ast);
  const area = file.split('/')[2];
  const harness = (load) => from(load) !== null && resolved(file, from(load)) === HARNESS;
  const own = [];
  const mine = (node) => own.includes(at(source, node)) || own.push(at(source, node));
  const loads = loading(all);
  for (const load of loads) if (harness(load) && !(load.type === 'ImportDeclaration' && load.specifiers.every((s) => s.type === 'ImportSpecifier' && s.imported.type === 'Identifier'))) mine(load);
  let imported = false;
  let calls = 0;
  const declared = [];
  for (const { node, above } of named(all, ['behavior'])) {
    const [parent, grand] = above;
    if (isProperty(parent)) continue;
    const called = parent.node.type === 'CallExpression' && parent.key === 'callee';
    const todo = parent.node.type === 'MemberExpression' && parent.key === 'object' && !parent.node.computed && parent.node.property.name === 'todo' && grand.node.type === 'CallExpression' && grand.key === 'callee';
    if (parent.node.type === 'ImportSpecifier' && harness(grand.node) && parent.node.imported.name === 'behavior' && parent.node.local.name === 'behavior') imported = true;
    else if (called || todo) {
      calls++;
      const [id, sentence] = (called ? parent : grand).node.arguments;
      if (written(id) && written(sentence)) declared.push(text(id));
    } else mine(node);
  }
  const unread = [];
  if (imported && !own.length) {
    for (const statement of ast.body) {
      const call = statement.type === 'ExpressionStatement' && statement.expression.type === 'CallExpression' && statement.expression;
      if (!call) continue;
      const { callee } = call;
      const todo = callee.type === 'MemberExpression' && !callee.computed && callee.object.type === 'Identifier' && callee.object.name === 'behavior' && callee.property.name === 'todo';
      if (!todo && !(callee.type === 'Identifier' && callee.name === 'behavior')) continue;
      const [id, sentence, why] = call.arguments;
      if (!written(id) || !written(sentence) || !ID.test(text(id)) || text(id).split('/')[0] !== area) continue;
      unread.push(span(id), span(sentence));
      if (todo && written(why)) unread.push(span(why));
    }
  }
  return { unread, own, loads: loads.map(from), calls, declared };
}

// A mutant of the fake: export const breaks and export const kills are
// what the mutants run reads. Written as plain strings (breaks =
// '<literal>', kills = { '<id>': '<words>', … }) they go unread; worked
// out some other way they are read as any code.
function readMutantFile(source) {
  const ast = parse(source);
  const unread = [];
  for (const statement of ast.body) {
    const d = statement.type === 'ExportNamedDeclaration' && statement.declaration?.type === 'VariableDeclaration' && statement.declaration.kind === 'const' && statement.declaration.declarations.length === 1 && statement.declaration.declarations[0];
    if (!d || d.id.type !== 'Identifier' || !d.init) continue;
    if (d.id.name === 'breaks' && written(d.init)) unread.push(span(d.init));
    if (d.id.name === 'kills' && d.init.type === 'ObjectExpression' && d.init.properties.every((p) => p.type === 'Property' && !p.computed && !p.shorthand && !p.method && p.kind === 'init' && written(p.key) && written(p.value))) {
      for (const p of d.init.properties) if (ID.test(text(p.key))) unread.push(span(p.key), span(p.value));
    }
  }
  return { unread, loads: loading(nodes(ast)).map(from) };
}

const orError = (read) => (...args) => {
  try {
    return read(...args);
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
    return { unread: [], own: [], loads: [], calls: 0, declared: [], error: e.message };
  }
};
export const areaFile = orError(readAreaFile);
export const mutantFile = orError(readMutantFile);
