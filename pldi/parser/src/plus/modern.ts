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
 *   for await                             for
 *   async function*                       function*
 *   import("m")                           require("m")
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
