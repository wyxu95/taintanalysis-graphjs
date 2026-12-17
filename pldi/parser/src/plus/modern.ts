import esprima = require("esprima");
import { parse as babelParse } from "babel-parser-plus";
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
 *   import("m")                           require("m")
 *   import d, { a as b } from "m"         const d = require("m"); const b = require("m").a
 *   export function f() {}                function f() {} exports.f = f
 *   export default e                      module.exports = e
 */

type Node = any;

const SKIP = new Set(["loc", "range", "start", "end", "leadingComments", "trailingComments", "innerComments", "comments", "tokens", "errors", "extra"]);
const FUNCTIONS = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"]);

// A new node at the place of another one
function at(place: Node, node: Node): Node {
    node.loc = place.loc;
    return node;
}

const identifier = (name: string, place: Node): Node => at(place, { type: "Identifier", name });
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

/* All nodes, the children first */

function rewrite(node: Node): any {
    if (Array.isArray(node)) {
        return node.flatMap(n => {
            const result = rewrite(n);
            return Array.isArray(result) ? result : [result];
        });
    }
    if (!node || typeof node.type !== "string") return node;
    Object.keys(node).forEach(k => {
        if (SKIP.has(k)) return;
        const result = rewrite(node[k]);
        // a statement that became several, where only one can be
        node[k] = Array.isArray(result) && !Array.isArray(node[k]) ? at(node[k], { type: "BlockStatement", body: result }) : result;
    });
    if (node.loc) node.loc = { start: { line: node.loc.start.line, column: node.loc.start.column }, end: { line: node.loc.end.line, column: node.loc.end.column } };

    if (FUNCTIONS.has(node.type)) {
        if (node.generator) node.async = false;
        return node;
    }
    switch (node.type) {
        case "AwaitExpression":
            return node.argument;
        case "ForInStatement":
        case "ForOfStatement":
            node.await = false;
            return node;
        case "CallExpression": {
            const callee = node.callee;
            if ((callee.type === "Import" || callee.name === "import") && node.arguments[0]?.type === "Literal") {
                node.callee = identifier("require", callee);
            } else if (callee.type === "Import") {
                node.callee = identifier("import", callee);
            }
            return node;
        }
        case "Literal":
            if (typeof node.value === "bigint") node.value = Number(node.value);
            return node;
        case "Program":
            node.body = node.body.flatMap(moduleStatement);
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
