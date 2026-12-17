# Graph.js+: what it is and how the configuration was made

Graph.js+ is `graphjs --plus` (README.md): the Graph.js of the PLDI 2024 paper's artifact (`--pldi`) with the changes below and
a `--config` of its own. The benchmark runs it next to `--pldi` and `--new` (the authors' newest version, 41badf5, in package
mode). This file states where its sinks, sources and files come from, what was changed, and what each change does.

The configuration comes from the benchmark's sink rule and from the roles of the cases. The changes are for forms of code that
occur in many packages, and for native functions, from the documentation of Node.js and JavaScript. `tests/plus/` has small
programs for them. Some of the changes were made after looking at labelled sinks of the benchmark; a section below says which.

## The base

The user of the benchmark decided on 2026-12-17 that Graph.js+ is built on the PLDI version: it is the version that the paper
describes, and Graph.js+ then differs from the column `--pldi` by these changes only. Run on each file, the two published
versions find the same number of sinks of the development sample, 7 of 19. A first Graph.js+ on the PLDI version is commit
4a1d750. From 2026-12-15 to 2026-12-17 Graph.js+ was built on the newest version; that version is 22ff4c0, with a full run of
2026-12-16.

## The configuration

**Sinks.** The published `config.json`, with its sinks of npm packages (shelljs, execa, cross-spawn, gray-matter, ...), and
the native functions of `evaluation-pipeline/misc/sinks.json`, the list that all + versions share. A function counts under
the name of its module with and without `node:`, and the functions of fs/promises also as `fs.promises`. Graph.js names a
sink by package and function, and a name has one class: the methods of `FileHandle`, `post` of the inspector's `Session`,
and `fs.write` (the published config has `write` of comandante in another class) are left out.

**Sources.** The parameters of all functions, as published, and the sources of the case's roles
(`evaluation-pipeline/misc/roles.py`, `plus/sources.json`, `plus/packages.json`):

| category | sources |
|---|---|
| `commandargs` | `process.argv`, `util.parseArgs` |
| `environment`, `stdin` | `process.env`, `process.stdin` |
| `file` | what the read functions of fs and fs/promises return, `createReadStream`, `fs/promises.open` |
| `remote` | `fetch`, the sockets of net and tls |
| `vsplugin` | `workspace.getConfiguration`, `openTextDocument`, `findFiles`, `fs.readFile`, `window.activeTextEditor` |
| `ghaction` | `getInput` and `getMultilineInput` of @actions/core, fields of the payload of @actions/github such as the title of an issue |
| `export` | nothing more: the parameters |

The parameters stay sources for every role. Graph.js analyzes one file at a time, so a value that comes from another file is
only seen as a parameter. The roles add sources, and they do not narrow the parameters. So the arguments of an MCP tool and the
request of an Express or Koa handler are sources. A source is a property of a named object, so the four fields of the shared
list that lie in lists have no row: the message, the author's name and the author's email of `commits[]`, and `page_name` of
`pages[]`.

**Third-party packages.** The benchmark's option `--packages listed` adds fs-extra and graceful-fs, which re-export fs;
`--plus` with it is called Graph.js++.

**Files.** `.js`, `.cjs`, `.mjs`, `.jsx`, `.ts`, `.cts`, `.mts`, `.tsx` without declaration files, and the programs that `bin`
of package.json names without an extension, outside node_modules; the entries of the package first. Each file is a run of its
own, as with `--pldi`.

## Changes

The way the PLDI version tracks data is unchanged. The changes are before it (the syntax tree), in its configuration and after
it (the queries), with one commit for each group.

1. **Syntax.** esprima 4 first, then `@babel/parser`, as in FAST+. The newer syntax, TypeScript and Flow become syntax of ES2017
   in the tree, with the positions of the file. A file with JSX stays without a graph, as with `--pldi`.
2. **Code forms.** `import` and `export`, `await`, patterns, rest and spread, tagged templates, and the calls of modules in
   compiled code become forms that the analysis follows.
3. **Native functions.** `f.call(o, a)`, `f.apply(o, [a])` and `f.bind(this)` are read as `f(a)` and `f`. With one argument,
   `call` and `apply` pass nothing on and stay as they are, so that `plugin.apply(x)` keeps `x`. The input of
   `readline.createInterface` and the args of `util.parseArgs` reach the result.
4. **Sources.** Two types: a property of a global variable or module, and what a call returns.
5. **Queries in memory.** The queries ask whether there is a path, and Cypher lists all of them, whose number grows
   exponentially with the graph. Here it is a search of the graph, with the same conditions.
6. **Limits of a run.** A stack of 7 MB and a heap of 8000 MB for the parser; `require()` without an argument, and a name with a
   quote or the separator `¿` in the graph's CSV files, no longer end a run.
7. **Time.** The analysis copies and merges its state in linear time, with the same graphs.

The branch `plus-on-pldi-natives` has one more commit: `push`, `unshift`, `splice`, `fill`, `set`, `add`, `append` and
`Object.assign` put their arguments into the object. It adds edges in the dependency builder.

## Use of the benchmark during development

**A sample of 28 cases** was the development sample: 10 vulnerable cases with 19 labelled sinks, and 18 benign ones. Errors
that these cases showed were repaired at their cause.

**The labelled sinks of the whole benchmark** were used three times while the first two Graph.js+ were developed. All times are
local.

1. *A check of the sink lines, 2026-12-15, 12:13 to 14:36 and about 16:20.* The lines of the labelled sinks in 1033 `.js` files,
   and then in 81 `.ts`, `.mjs` and `.cjs` files, were compared with the sink statements in the graphs. 328 labels of the `.js`
   files were not recognised. After reading their code, these forms were added: `(0, m.f)(x)` and `m.default.f(x)` of compiled
   code, patterns in parameters and `for-of` loops, and assignments to patterns. The files with an empty graph led to errors in
   the parser. **This version has these forms.**
2. *A table of the effect of each change, 2026-12-15, 16:32 to 18:01.* The code was complete before it (51a0ffa), and no change
   of the code followed from it.
3. *The same table for the version on the newest Graph.js, finished on 2026-12-16 at 08:04.* It led to repairs of that version
   in 22ff4c0. The PLDI version has no need of them or is used without them, so this version has none of them.

On 2026-12-15, about 23:58, reports of a test of the pipeline on buns@1.1.6 were read. The repair that followed was for a rule
that this version doesn't have.

Since the third use, the development uses the 28 cases, small programs and files without labels.

## Effect of each change

Each row adds changes to the row above. Measured on 2026-12-17 on the 28 cases of the development sample, every file that
`--plus` analyzes (579 in the vulnerable cases, 193 in the benign ones), with 300 s per file. Reports are counted by file, line
and class, without prototype pollution; that stays at 9 reports in the vulnerable cases and none in the benign ones.

| version | sinks found, of 19 | reports, vulnerable | reports, benign | files without a graph |
|---|---|---|---|---|
| `--pldi`, `.js` files only (its full run) | 7 | 75 | 3 | |
| + sinks of the shared list, the files of `--plus`, limits, queries in memory | 13 | 154 | 10 | 146 |
| + syntax | 13 | 209 | 18 | 4 |
| + code forms and native functions | 16 | 376 | 38 | 3 |
| + sources of the roles | 16 | 401 | 38 | 3 |

No row loses a report of the row above. The files without a graph include 2 that reach the 300 s. The version on the newest
Graph.js (22ff4c0) finds the same 16 sinks, with 402 and 44 reports. The numbers are of a sample that the development used; a
full run gives those of the benchmark. They were measured before JSX was left out; none of these files changes by it.

## Checks

- **`--pldi` and `--new`:** the graphs of 240 files (160 of the development cases, 80 of npm packages) are the same byte for
  byte as before.
- **Queries in memory:** on 535 graphs of the full run of `--pldi` (the development cases), the same detections as Neo4j:
  71, 9 of them prototype pollution.
- **`tests/plus`:** 334 programs, each with one sink. 286 have the right result. 42 flows are missed and 6 programs without a
  flow are reported; both are listed there as known limits.
- **The examples of the changes** were run with the published parser, configuration and queries as well.

## Limits

- A file with JSX is not analyzed, also the code in it that is no JSX.
- The result of a call depends on all its arguments, also when the function returns a constant: `exec(h(x))` with
  `function h(q) { return "ls" }` is reported. This is the PLDI version's rule.
- What a function returns besides its parameters doesn't reach its calls: `process.env`, or a variable around the function.
- A variable that a callback assigns (`body += chunk`) keeps its old value outside the callback.
- `o[k] = x` and `a[0] = x` are seen by a read of the same property.
- The value that a callback returns does not reach the result of the call: `map(() => x)`, `replace(a, () => x)`.
- `client.call(x, 1)` loses `x`, as it looks like `f.call(o, 1)`, and `cp.exec.bind(other)` is not followed.
- A method with the name of a sink that has no module counts as the sink: `bean.import(x)`, as published for `eval` and
  `require`.
- `m.default` is read as `m` for every object.
- A function that is kept in a property and called elsewhere (`this._spawn`, `api.fs.readFile`).
- The parser runs out of time on files with large graphs, mostly bundles over 500 KB, and on a few small ones (adm-zip's
  `methods/inflater.js`).
- Every parameter is a source, so a constant that another file passes is one as well.
