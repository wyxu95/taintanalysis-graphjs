import esprima = require("esprima");
import { parse as babelParse } from "babel-parser-plus";
import { capturedNames } from "../utils/utils";
const modernize = require("./modernize");
const babelLower = require("./babel-lower");

/*
 * --plus: the AST of files that esprima 4 rejects, and the code forms that the analysis doesn't follow, as ones it does.
 * The nodes keep the locations of the file.
 *
 * Parsing follows FAST+ (Anemone95/fast, 718ee51): esprima 4 first, as a module and then as a script (sloppy mode), then
 * @babel/parser. modernize.js and babel-lower.js are FAST+'s: they turn the nodes of newer syntax, TypeScript, Flow and
 * JSX into nodes of ES2017. The rewriting below then applies to every file:
 *   await e, for await                    e, for
 *   async function*                       function*
 *   (0, m.f)(e), m.default.f              m.f(e), m.f: calls of modules in compiled code
 *   import("m")                           require("m")
 *   import d, { a as b } from "m"         const d = require("m"); const b = require("m").a
 *   export function f() {}                function f() {} exports.f = f
 *   export default e                      module.exports = e
 *   const { a: b, c = 1, d: { e } } = o   const b = o.a, c = o.c || 1, _o = o.d, e = _o.e; the same for patterns in
 *                                         parameters, loops, catch and assignments. Array patterns stay, with a name
 *                                         for each element that is a pattern.
 *   f.call(o, a), f.apply(o, [a]), f.bind(o)   f(a), f(a), f; Array.prototype.m.call(o, a): o.m(a)
 *   [].slice.call(arguments)              [arguments[0]]
 *   (...a) => {}, [...a, b], f(...a)      (a) => {}, [a, b], f(a)
 *   String.raw`a${b}`                     String.raw(`a${b}`)
 *   globalThis.process                    process
 *   createInterface({ input: e }),        createInterface({ input: e }, e), parseArgs({ args: e }, e): the data that the
 *   parseArgs({ args: e })                result carries
 *   let s = ""; f(() => { s += e })       let s = _captured(""): a variable that another function assigns gets an object,
 *                                         which dep_builder.ts connects to the values assigned there
 */

type Node = any;

const SKIP = new Set(["loc", "range", "start", "end", "leadingComments", "trailingComments", "innerComments", "comments", "tokens", "errors", "extra"]);
const FUNCTIONS = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"]);

let names = 0;

// A new node at the place of another one
function at(place: Node, node: Node): Node {
    node.loc = place.loc;
    return node;
}

const identifier = (name: string, place: Node): Node => at(place, { type: "Identifier", name });
const temporary = (place: Node): Node => identifier(`_object${++names}`, place);
const member = (object: Node, name: string, place: Node): Node =>
    at(place, { type: "MemberExpression", computed: false, object, property: identifier(name, place) });
const requireCall = (source: Node, place: Node): Node =>
    at(place, { type: "CallExpression", callee: identifier("require", place), arguments: [source] });
const declarator = (id: Node, init: Node, place: Node): Node => at(place, { type: "VariableDeclarator", id, init });
const declaration = (kind: string, declarations: Node[], place: Node): Node => at(place, { type: "VariableDeclaration", kind, declarations });
const statement = (expression: Node, place: Node): Node => at(place, { type: "ExpressionStatement", expression });
const assignment = (left: Node, right: Node, place: Node): Node =>
    statement(at(place, { type: "AssignmentExpression", operator: "=", left, right }), place);

// The name of an import or export specifier, which can be a string
const specifierName = (node: Node): string => node.type === "Literal" ? String(node.value) : node.name;

/* Patterns */

// { a, b }: the analysis reads it itself
function isPlain(pattern: Node): boolean {
    return pattern.type === "ObjectPattern" && pattern.properties.every((p: Node) =>
        p.type === "Property" && !p.computed && p.value.type === "Identifier" && p.key.name === p.value.name);
}

// Whether the analysis reads a pattern itself: { a, b }, or [a, b]
function isRead(pattern: Node): boolean {
    return pattern.type === "ArrayPattern" ? pattern.elements.every((e: Node) => !e || e.type !== "ObjectPattern" && !(e.type === "AssignmentPattern" && e.left.type !== "Identifier") && e.type !== "ArrayPattern")
        : pattern.type !== "ObjectPattern" || isPlain(pattern);
}

// The declarations of the names of a pattern, with the values from `init`
function flatten(pattern: Node, init: Node, place: Node, result: Node[]): void {
    let target = pattern;
    let value = init;
    if (target.type === "AssignmentPattern") {
        value = at(place, { type: "LogicalExpression", operator: "||", left: value, right: target.right });
        target = target.left;
    }
    if (target.type === "ArrayPattern" && !isRead(target)) {
        const inner: Array<[Node, Node]> = [];
        target.elements = target.elements.map((e: Node) => {
            if (!e || isRead({ type: "ArrayPattern", elements: [e] })) return e;
            const name = temporary(e);
            inner.push([e, identifier(name.name, e)]);
            return name;
        });
        result.push(declarator(target, value, place));
        inner.forEach(([e, name]) => { flatten(e, name, e, result); });
        return;
    }
    if (target.type !== "ObjectPattern") {
        result.push(declarator(target, value, place));
        return;
    }
    let object = value;
    if (object.type !== "Identifier") {
        object = temporary(place);
        result.push(declarator(object, value, place));
    }
    target.properties.forEach((p: Node) => {
        if (p.type === "RestElement") result.push(declarator(p.argument, identifier(object.name, p), p));
        else flatten(p.value, at(p, { type: "MemberExpression", computed: p.computed || p.key.type === "Literal", object: identifier(object.name, p), property: p.key }), p, result);
    });
}

function flattenDeclarations(node: Node): void {
    node.declarations = node.declarations.flatMap((d: Node) => {
        if (!d.init || isRead(d.id)) return [d];
        const result: Node[] = [];
        flatten(d.id, d.init, d, result);
        return result;
    });
}

const isPatternAssignment = (node: Node): boolean =>
    node.type === "AssignmentExpression" && node.operator === "=" && (node.left.type === "ObjectPattern" || !isRead(node.left));

// ({ a, b: c.d } = o) as assignments
function flattenAssignment(node: Node): Node[] {
    const result: Node[] = [];
    flatten(node.left, node.right, node, result);
    return result.map(d => at(d, { type: "AssignmentExpression", operator: "=", left: d.id, right: d.init }));
}

// The parameters that are patterns with more than names become variables of the body
function flattenParameters(node: Node): void {
    const first: Node[] = [];
    node.params = node.params.map((p: Node) => {
        const pattern = p.type === "AssignmentPattern" ? p.left : p;
        if (isRead(pattern) && (pattern === p || pattern.type !== "ObjectPattern")) return p;
        const name = temporary(p);
        const declarations: Node[] = [];
        flatten(pattern, identifier(name.name, p), p, declarations);
        if (declarations.length) first.push(declaration("let", declarations, p));
        return pattern === p ? name : at(p, { type: "AssignmentPattern", left: name, right: p.right });
    });
    if (!first.length) return;
    if (node.body.type !== "BlockStatement") {
        node.body = at(node.body, { type: "BlockStatement", body: [at(node.body, { type: "ReturnStatement", argument: node.body })] });
        node.expression = false;
    }
    node.body.body.unshift(...first);
}

function flattenLoop(node: Node): void {
    const pattern = node.left.type === "VariableDeclaration" ? node.left.declarations[0].id : node.left;
    if (pattern.type !== "ObjectPattern" && pattern.type !== "ArrayPattern") return;
    const name = temporary(pattern);
    const declarations: Node[] = [];
    flatten(pattern, identifier(name.name, pattern), pattern, declarations);
    const body = node.body.type === "BlockStatement" ? node.body.body : [node.body];
    node.left = declaration("let", [declarator(name, null, pattern)], pattern);
    node.body = at(node.body, { type: "BlockStatement", body: [...(declarations.length ? [declaration("let", declarations, pattern)] : []), ...body] });
}

function flattenCatch(node: Node): void {
    if (!node.param || node.param.type === "Identifier") return;
    const name = temporary(node.param);
    const declarations: Node[] = [];
    flatten(node.param, identifier(name.name, node.param), node.param, declarations);
    if (declarations.length) node.body.body.unshift(declaration("let", declarations, node.param));
    node.param = name;
}

/* ES modules */

function boundNames(pattern: Node): Node[] {
    switch (pattern?.type) {
        case "Identifier": return [pattern];
        case "ObjectPattern": return pattern.properties.flatMap((p: Node) => boundNames(p.type === "RestElement" ? p.argument : p.value));
        case "ArrayPattern": return pattern.elements.flatMap(boundNames);
        case "AssignmentPattern": return boundNames(pattern.left);
        case "RestElement": return boundNames(pattern.argument);
        default: return [];
    }
}

// The export `name` of a module: the module itself for the default one
function imported(source: Node, name: string, place: Node): Node {
    const call = requireCall({ ...source }, place);
    return name === "default" ? call : member(call, name, place);
}

function exported(name: string, value: Node, place: Node): Node {
    return assignment(name === "default" ? member(identifier("module", place), "exports", place) : member(identifier("exports", place), name, place), value, place);
}

function moduleStatement(node: Node): Node[] {
    switch (node.type) {
        case "ImportDeclaration":
            if (!node.specifiers.length) return [statement(requireCall(node.source, node), node)];
            return node.specifiers.map((s: Node) => declaration("const",
                [declarator(s.local, imported(node.source, s.type === "ImportSpecifier" ? specifierName(s.imported) : "default", s), s)], s));
        case "ExportNamedDeclaration":
            if (node.declaration) {
                const d = node.declaration;
                if (d.type === "BlockStatement") return [d]; // a TypeScript namespace (babel-lower.js)
                const bound: Node[] = d.type === "VariableDeclaration" ? d.declarations.flatMap((v: Node) => boundNames(v.id)) : [d.id];
                return [d, ...bound.map(n => exported(n.name, identifier(n.name, n), n))];
            }
            return node.specifiers.map((s: Node) => exported(specifierName(s.exported),
                node.source ? imported(node.source, specifierName(s.local), s) : identifier(specifierName(s.local), s), s));
        case "ExportAllDeclaration": {
            const call = requireCall(node.source, node);
            return [node.exported ? exported(specifierName(node.exported), call, node) : statement(call, node)];
        }
        case "ExportDefaultDeclaration": {
            const d = node.declaration;
            if (d.type !== "FunctionDeclaration" && d.type !== "ClassDeclaration") return [exported("default", d, node)];
            d.id = d.id ?? identifier("_default", d);
            return [d, exported("default", identifier(d.id.name, d), d)];
        }
        default:
            return [node];
    }
}

/* Native functions */

// `arguments` as a list of values: the analysis knows arguments[0]
const values = (node: Node): Node => node?.name !== "arguments" ? node
    : at(node, { type: "MemberExpression", computed: true, object: node, property: at(node, { type: "Literal", value: 0, raw: "0" }) });
const spread = (nodes: Node[]): Node[] => nodes.map((n: Node) => n?.type === "SpreadElement" ? values(n.argument) : n);
const propertyName = (node: Node): string | undefined =>
    node.type === "MemberExpression" && !node.computed ? node.property.name : undefined;

// The option of a call's object argument whose data the result carries
const CARRIED: Record<string, string> = { createInterface: "input", parseArgs: "args" };

function nativeCall(node: Node): Node {
    const callee = node.callee;
    const name = propertyName(callee);
    const args = node.arguments;
    if (name === "bind" && args.length === 1) return callee.object;
    if (name === "call" || name === "apply") {
        const target = callee.object;
        const method = propertyName(target);
        const rest = name === "call" ? args.slice(1) : args[1]?.type === "ArrayExpression" ? args[1].elements.filter((e: Node) => e) : args.slice(1, 2).map(values);
        // Array.prototype.slice.call(o, 1), [].slice.call(o, 1)
        const isBorrowed = method && args.length && (propertyName(target.object) === "prototype" || target.object.type === "ArrayExpression");
        if (isBorrowed && args[0].name === "arguments") return at(node, { type: "ArrayExpression", elements: [values(args[0])] });
        node.callee = isBorrowed ? at(target, { ...target, object: args[0] }) : target;
        node.arguments = rest;
        return node;
    }
    const option = CARRIED[name ?? callee.name];
    const value = option && args[0]?.type === "ObjectExpression" &&
        args[0].properties.find((p: Node) => p.type === "Property" && p.key.name === option)?.value;
    if (value) args.push({ ...value });
    return node;
}

/* Variables that another function than their own assigns */

function captured(program: Node): void {
    type Scope = { names: Map<string, Node | null>, parent: Scope | null };
    const found = new Set<Node>();

    function declare(node: Node, scope: Scope, isLoop: boolean = false): void {
        if (Array.isArray(node)) { node.forEach(n => { declare(n, scope); }); return; }
        if (!node || typeof node.type !== "string") return;
        if (node.type === "VariableDeclarator") {
            boundNames(node.id).forEach(n => scope.names.set(n.name, isLoop || node.id.type !== "Identifier" ? null : node));
        }
        if (node.type === "FunctionDeclaration" || node.type === "ClassDeclaration") scope.names.set(node.id?.name, null);
        if (FUNCTIONS.has(node.type)) return;
        const isForLoop = node.type === "ForInStatement" || node.type === "ForOfStatement";
        Object.keys(node).forEach(k => {
            if (SKIP.has(k)) return;
            if (isForLoop && k === "left" && node.left.type === "VariableDeclaration") node.left.declarations.forEach((d: Node) => { declare(d, scope, true); });
            else declare(node[k], scope);
        });
    }

    function visit(node: Node, scope: Scope): void {
        if (Array.isArray(node)) { node.forEach(n => { visit(n, scope); }); return; }
        if (!node || typeof node.type !== "string") return;
        if (node.type === "AssignmentExpression" && node.left.type === "Identifier") {
            let owner: Scope | null = scope;
            while (owner && !owner.names.has(node.left.name)) owner = owner.parent;
            const d = owner !== scope && owner?.names.get(node.left.name);
            if (d) {
                found.add(d);
                capturedNames.add(node.left.name);
            }
        }
        let inner = scope;
        if (FUNCTIONS.has(node.type)) {
            inner = { names: new Map(), parent: scope };
            node.params.forEach((p: Node) => { boundNames(p).forEach(n => inner.names.set(n.name, null)); });
            declare(node.body, inner);
        }
        Object.keys(node).forEach(k => { if (!SKIP.has(k)) visit(node[k], inner); });
    }

    const top: Scope = { names: new Map(), parent: null };
    declare(program.body, top);
    visit(program.body, top);
    found.forEach(d => {
        // these have an object of their own; the others are no object, or that of another variable
        if (["ObjectExpression", "ArrayExpression", "NewExpression", "CallExpression"].includes(d.init?.type) || FUNCTIONS.has(d.init?.type)) return;
        const isEmpty = !d.init || d.init.type === "Literal" || d.init.name === "undefined";
        d.init = at(d, { type: "CallExpression", callee: identifier("_captured", d), arguments: isEmpty ? [] : [d.init] });
    });
}

/* All nodes, the children first */

function isDefault(node: Node): boolean {
    return node.type === "MemberExpression" && (node.computed ? node.property.value : node.property.name) === "default";
}

function rewrite(node: Node): any {
    if (Array.isArray(node)) {
        return node.flatMap(n => {
            const result = rewrite(n);
            return Array.isArray(result) ? result : [result];
        });
    }
    if (!node || typeof node.type !== "string") return node;
    if (node.type === "ExpressionStatement" && isPatternAssignment(node.expression)) {
        return rewrite(flattenAssignment(node.expression).map(a => statement(a, a)));
    }
    Object.keys(node).forEach(k => {
        if (SKIP.has(k)) return;
        const result = rewrite(node[k]);
        // a statement that became several, where only one can be
        node[k] = Array.isArray(result) && !Array.isArray(node[k]) ? at(node[k], { type: "BlockStatement", body: result }) : result;
    });
    if (node.loc) node.loc = { start: { line: node.loc.start.line, column: node.loc.start.column }, end: { line: node.loc.end.line, column: node.loc.end.column } };

    if (FUNCTIONS.has(node.type)) {
        if (node.generator) node.async = false;
        node.params = node.params.map((p: Node) => p.type === "RestElement" ? p.argument : p);
        flattenParameters(node);
        return node;
    }
    switch (node.type) {
        case "AwaitExpression":
            return node.argument;
        case "ForInStatement":
        case "ForOfStatement":
            node.await = false;
            flattenLoop(node);
            return node;
        case "VariableDeclaration":
            flattenDeclarations(node);
            return node;
        case "AssignmentExpression":
            return isPatternAssignment(node) ? at(node, { type: "SequenceExpression", expressions: flattenAssignment(node) }) : node;
        case "CatchClause":
            flattenCatch(node);
            return node;
        case "CallExpression": {
            const callee = node.callee;
            if (callee.type === "SequenceExpression" && callee.expressions.length === 2 && callee.expressions[0].type === "Literal") {
                node.callee = callee.expressions[1];
            } else if ((callee.type === "Import" || callee.name === "import") && node.arguments[0]?.type === "Literal") {
                node.callee = identifier("require", callee);
            } else if (callee.type === "Import") {
                node.callee = identifier("import", callee);
            }
            // `this` as an argument: the analysis knows it as a variable
            node.arguments = spread(node.arguments).map((a: Node) => a.type === "ThisExpression" ? identifier("this", a) : a);
            return nativeCall(node);
        }
        case "NewExpression":
            node.arguments = spread(node.arguments);
            return node;
        case "ArrayExpression":
            node.elements = spread(node.elements);
            return node;
        case "TaggedTemplateExpression":
            return at(node, { type: "CallExpression", callee: node.tag, arguments: [node.quasi] });
        case "MemberExpression":
            if (isDefault(node.object)) node.object = node.object.object;
            if (node.object.name === "globalThis" && ["process", "require"].includes(propertyName(node) ?? "")) return node.property;
            return node;
        case "Literal":
            if (typeof node.value === "bigint") node.value = Number(node.value);
            return node;
        case "Program":
            node.body = node.body.flatMap(moduleStatement);
            captured(node);
            return node;
        default:
            return node;
    }
}

function parse(content: string, fileName: string): Node {
    const isTypeScript = /\.[cm]?tsx?$/.test(fileName);
    const syntax = isTypeScript ? ["typescript", ...(fileName.endsWith("x") ? ["jsx"] : [])] : ["flow", "jsx"];
    const options = { loc: true, tolerant: true };
    try {
        return esprima.parseModule(content, options);
    } catch (e) {
        try {
            return esprima.parseScript(content, options);
        } catch (_) { /* newer syntax */ }
        try {
            return modernize(babelLower(babelParse(content, {
                sourceType: "unambiguous",
                errorRecovery: true,
                createImportExpressions: true,
                allowReturnOutsideFunction: true,
                allowAwaitOutsideFunction: true,
                allowImportExportEverywhere: true,
                plugins: [["estree", { classFeatures: true }], ...syntax, "decorators-legacy"]
            } as any).program));
        } catch (_) {
            throw e;
        }
    }
}

export function parseModern(content: string, fileName: string): any {
    return rewrite(modernize.fillHoles(parse(content, fileName)));
}
