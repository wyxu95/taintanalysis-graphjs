# Graph.js+: how the configuration was made

Graph.js+ is the PLDI 2024 artifact's Graph.js with `--plus` and a `--config` of its own (README.md). The paper's
benchmark runs it next to the artifact's version. This file states where its sinks, sources and files come from, what was
changed in the tool, and what each change does.

The configuration comes from the benchmark's sink rule and from the roles of the cases. The changes to the tool are for
forms of code that occur in many packages (syntax, module systems, compiled code). The result of a single case gave no
sink, source or rule.

## Sets

**Sinks.** The published `pldi/config.json`, with its ten sinks of npm packages (shelljs, execa, cross-spawn,
gray-matter, ...), and the native functions of `evaluation-pipeline/misc/sinks.json`, the list that all + versions share.
A function counts under the name of its module, with and without `node:`, and under the packages that re-export it
(fs-extra, graceful-fs). The functions of fs/promises also count as `fs.promises`. Graph.js names a sink by package and
function, so these entries of the list are left out: the methods of `FileHandle`, `post` of the inspector's `Session`, and
`fs.write`, whose name the published config uses for another class (comandante).

**Sources.** The parameters of all functions, as published, and the sources of the case's roles
(`evaluation-pipeline/misc/roles.py`, `pldi/plus/sources.json`):

| category | sources |
|---|---|
| `commandargs`, `environment`, `stdin` | `process.argv`, `process.env`, `process.stdin` |
| `file` | what the read functions of fs and fs/promises return |
| `remote` | `fetch`, the sockets of net and tls |
| `ghaction` | `getInput`, `getMultilineInput`, `getExecOutput`, `github.context.payload` |
| `vsplugin` | `workspace.getConfiguration`, `workspace.findFiles`, `workspace.fs.readFile` |
| `export` | nothing more: the parameters |

The parameters stay sources for every role. Graph.js analyzes one file at a time, so a value that comes from another file
is only seen as a parameter. The roles add sources, and they do not narrow the parameters.

**Files.** `.js`, `.cjs`, `.mjs`, `.jsx`, `.ts`, `.cts`, `.mts`, `.tsx` without declaration files, and the programs that
`bin` of package.json names without an extension, outside node_modules. The artifact's script takes `.js` files.

## Changes to the tool

1. Parsing: esprima 4 first, then `@babel/parser`, as in FAST+. The newer syntax becomes syntax of ES2017 in the tree.
2. Rewriting: `await`, `import` and `export`, patterns with other names or defaults, and the module calls of compiled code
   become forms that the analysis follows (`pldi/parser/src/plus/modern.ts`).
3. Two types of sources: properties of global variables, and what calls return.
4. Files that stopped the artifact's version: names with quotes in the graph's CSV files, `require()` without arguments,
   deep syntax trees (a stack of 7 MB).
5. Faster copies of the analysis state, with the same graphs.

## Effect of each change

Labelled sinks in the files of the packages themselves, outside node_modules: 1407 in `.js` files and 129 in other files.
A sink counts when the injection query would report it: in the graph, a tainted parameter or source reaches the sink of a
statement inside the labelled lines (or those of an alternative), with the class of the vulnerability. Each row adds one
change. The time limit was 120 s per file.

| version | found in `.js` files | found in other files | reports in these 1116 files |
|---|---|---|---|
| published | 668 | (9) | 1149 |
| + shared sinks | 740 | (9) | 1514 |
| + parsing | 808 | 19 | 1843 |
| + rewriting | 1133 | 93 | 3429 |
| + sources of the roles | 1148 | 93 | 3426 |

The published version's run doesn't read the other files; the numbers in parentheses say what it would find in them. A
change loses no sink that the version before finds, except for two in framework@f1e94c1/index.js, which is near the time
limit. The files with a labelled sink are 1116 of the dataset's, and the table says nothing about false positives; the
scores of the full runs do both.

## Checks

- **Without `--plus`:** the graphs are the same byte for byte as those of the artifact's version, for 1155 files before the
  last changes to the parser and for 500 after them.
- **Positions:** 21553 calls of functions of the shared list (`require` not counted), in the 1033 `.js` files with a labelled sink and in 3754
  random files of the other types, have the position of the call in the file.
- **10 vulnerable cases**, `.js` files only (commit 94820c3): 15 of 19 labelled sinks reported, 7 by the published version, which reports nothing that
  Graph.js+ misses. 354 detections instead of 84. No file is rejected, 99 of 557 with the published version.
- **15 benign cases**, drawn at random from the 55 with at most 150 files that import fs, child_process, vm, fs-extra or
  graceful-fs: 53 reports and 2 false positives by the rule of `evaluation-pipeline/misc/score.sql`, 3 and 0 with the
  published version. Both false positives are in detect-libc@2.1.2, whose `lib/filesystem.js` opens a path that another
  file passes to it as a constant.

## Limits

- A function that is kept in a property and called elsewhere (`this._spawn`, `api.fs.readFile`) is not followed.
- Files with large graphs run out of time: bundles of several hundred KB.
