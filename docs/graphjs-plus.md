# Graph.js+: what it is and how the configuration was made

Graph.js+ is `graphjs --plus` (README.md): the authors' newest version (formalsec/graphjs 41badf5, `--new`) with the
changes below and a `--config` of its own. The benchmark runs it next to `--pldi` (the PLDI 2024 artifact, every file) and
`--new` (package mode). This file states where its sinks, sources and files come from, what was changed, and what each
change does.

The configuration comes from the benchmark's sink rule and from the roles of the cases. The changes are for forms of code
that occur in many packages, and for native functions, from the documentation of Node.js and JavaScript. `tests/plus/` has
small programs for them. Some of the changes were made after looking at labelled sinks of the benchmark; the next section
says which.

## Use of the benchmark during development

**A sample of 28 cases** was the development sample: 10 vulnerable cases with 19 labelled sinks, and 18 benign ones. Errors
that these cases showed were repaired at their cause.

**The labelled sinks of the whole benchmark** were used three times. All times are local.

1. *A check of the sink lines, 2026-12-15, 12:13 to 14:36 and about 16:20,* with the first Graph.js+ on `--pldi`. The lines
   of the labelled sinks in 1033 `.js` files, and then in 81 `.ts`, `.mjs` and `.cjs` files, were compared with the sink
   statements in the graphs. 328 labels of the `.js` files were not recognised. After reading their code, these forms were
   added: `(0, m.f)(x)` and `m.default.f(x)` of compiled code, patterns in parameters and `for-of` loops, and assignments to
   patterns. The files with an empty graph led to errors in the parser.
2. *A table of the effect of each change, 2026-12-15, 16:32 to 18:01,* with the first Graph.js+, on the 1116 files with a
   labelled sink outside node_modules. The code was complete before it (51a0ffa), and no change of the code followed from it.
3. *The same table for this version, finished on 2026-12-16 at 08:04,* compared with the one of the first Graph.js+. 54
   labelled sinks in 38 files were found only by the first Graph.js+, and 27 only by commit 6b02b9d. Of the 54, 35 are in
   files that name fs-extra, graceful-fs or @actions, which the configuration leaves out; one was a time limit; one
   (check-branches@0.0.19) stays lost. The other 17 led to the repairs 5 to 9 below, in commit 22ff4c0, which finds them.

**One more case:** on 2026-12-15, about 23:58, a test of the pipeline on buns@1.1.6 gave many reports. Reading them showed an
error in addition 4 that reported constant paths. It was repaired in commit 7a62af6.

The forms of the first use and the repair of buns are in 6b02b9d and in 22ff4c0, the repairs of the third use only in
22ff4c0.

The repairs are general: they concern forms of the language, such as a variable that is assigned again from itself in a
callback, or errors in how the newest version and the additions handle them. 23 further programs, written after the repairs
(`tests/plus`, "assigned again and returned"), vary these forms: the analysis of 6b02b9d gives the expected result for 16,
22ff4c0 for all. Since the third use, the development uses the 28 cases, small programs and files without labels.

## The three versions

| option | version | input | Neo4j |
|---|---|---|---|
| `--pldi` | artifact of the PLDI 2024 paper | each `.js` file | for graphs that its queries can match in |
| `--new` | 41badf5 | the package; the parser follows `require` from `main` | for graphs that its queries can match in |
| `--plus` | 41badf5 with the changes below | each file, also ES modules and TypeScript | none |

The authors use the newest version in Explode.js: Marques et al., *Automated Exploit Generation for Node.js Packages*,
PLDI 2025, doi:10.1145/3729304. The repository of Explode.js has graphjs as a submodule, at c046281 on 2026-12-15, which has
the code of 41badf5.

## Sets

**Sinks.** The published `config.json`, with its sinks of npm packages (shelljs, execa, cross-spawn, gray-matter, ...), and
the native functions of `evaluation-pipeline/misc/sinks.json`, the list that all + versions share. A function counts under
the name of its module with and without `node:`, and the functions of fs/promises also as `fs.promises`. Graph.js names a
sink by package and function, and a name has one class: the methods of `FileHandle`, `post` of the inspector's `Session`,
and `fs.write` (the published config has `write` of comandante in another class) are left out.

**Sources.** The parameters of all functions, as published, the published yargs, and the sources of the case's roles
(`evaluation-pipeline/misc/roles.py`, `plus/sources.json`):

| category | sources |
|---|---|
| `commandargs` | `process.argv`, `util.parseArgs` |
| `environment`, `stdin` | `process.env`, `process.stdin` |
| `file` | what the read functions of fs and fs/promises return, `createReadStream`, `fs/promises.open` |
| `remote` | `fetch`, the sockets of net and tls |
| `vsplugin` | `workspace.getConfiguration`, `openTextDocument`, `findFiles`, `fs.readFile`, `window.activeTextEditor` |
| `export` | nothing more: the parameters |

The parameters stay sources for every role. Graph.js analyzes one file at a time, so a value that comes from another file is
only seen as a parameter. The roles add sources, and they do not narrow the parameters.

**Third-party packages.** What the published Graph.js has for a package stays; the configuration adds none. The benchmark's
option `--packages listed` adds the packages of `evaluation-pipeline/misc/packages.json`. Graph.js takes the parameters of
every function as sources, as published, so the request of an Express or Koa handler and the arguments of an MCP tool are
sources with and without the option. The option adds only the @actions rows (`plus/packages.json`) and fs-extra and
graceful-fs.

**Files.** `.js`, `.cjs`, `.mjs`, `.jsx`, `.ts`, `.cts`, `.mts`, `.tsx` without declaration files, and the programs that `bin`
of package.json names without an extension, outside node_modules; the entries of the package first. Each file is a run of
its own that doesn't follow `require`: the parameters of all functions are sources, so a sink in a required file is found in
the run on that file.

## Changes

**Repairs of the newest version**, whose results differ from `--pldi` here:
1. `arguments[0]` is a parameter. The newest version creates an object for `arguments` first, so its code for it never runs.
2. `x = yargs.argv`, where `x` was declared before, is a source. The injection query starts from a declaration.
3. An argument that a function returns in a property of an object (`return { target: path.join(cache) }`) reaches the
   result.
4. A file `path.js` that requires `path` is not linked to itself. The parser ended with an error.
5. `name = path.join(name, "index.html")` in a callback reads the old `name`. The newest version gives `name` its new object
   before it reads the arguments.
6. A variable that a callback assigns in one branch keeps its old value as well.
7. The arguments of a call reach the result when the function was analysed several times. The parser makes new objects for the
   parameters each time, and the query compared the name of one of them.
8. What a function returns besides its parameters reaches its calls: `process.env`, a variable around the function, what a
   callback in it adds.
9. `this` as an argument of a call is the object.

**Additions**
1. Parsing: esprima 4 first, then `@babel/parser`, as in FAST+. The newer syntax becomes syntax of ES2017 in the tree, with
   the positions of the file.
2. Code forms: `await`, `import` and `export`, patterns, rest and spread, and the module calls of compiled code become forms
   that the analysis follows.
3. Native functions: methods that put their arguments into their object (`push`, `set`, `add`, ...), `Object.assign`, the write
   of an element, `call`, `apply`, `bind`, `readline.createInterface`, `util.parseArgs`.
4. Variables that another function assigns (`body += chunk` in a callback).
5. Two types of sources: properties of global variables, and what calls return.

**Queries in memory.** This changes how the same question is answered: `--plus` asks whether there is a path from a source to
a sink, and the Cypher queries list all paths, whose number grows exponentially with the graph. It is a search of the graph
without Neo4j, with the conditions on the edges of the Cypher queries, and a difference from `--new` that makes `--plus`
faster. On 989 stored graphs of single files, the search gave the same detections as Neo4j for 988 and one more for the other
(repair 2). With the repairs 5 to 9, no graph loses a detection and 8 have more. The graph of jquery takes 1 s instead of 48 s.

**Limits of a run.** A stack of 7 MB and a heap of 8000 MB for the parser; names with quotes in the graph's CSV files;
`require()` without arguments.

**Crashes of the newest version.** In package mode, two places of the code that links files end the parser with an error:
`result[property]` in `retrieveFunctionGraph` (`parser/src/utils/multifile.ts`) and `params[index + 1].identifier`
(`parser/src/parser.ts`). `--new` keeps them, and its full run counts them. `--plus` analyzes each file on its own and doesn't
run this code (repair 4).

## Effect of each change

Each row adds one change to the row above. Measured on 2026-12-16 on the 28 cases of the development sample, every file that
`--plus` analyzes (579 in the vulnerable cases, 193 in the benign ones), with 120 s per file, and on the 288 programs of
`tests/plus` that have a flow to a sink. Reports are counted by file, line and class.

| version | sinks found, of 19 | reports, vulnerable | reports, benign | programs, of 288 |
|---|---|---|---|---|
| the newest version, on every file | 7 | 85 | 5 | 133 |
| + repairs 1 to 3 | 8 | 88 | 5 | 137 |
| + sinks of the shared list | 13 | 157 | 12 | 161 |
| + parsing | 13 | 217 | 23 | 179 |
| + rewriting of code forms | 16 | 383 | 44 | 219 |
| + native functions and assigned variables | 16 | 386 | 44 | 242 |
| + sources of the roles | 16 | 400 | 44 | 272 |
| + repairs 5 to 9 | 16 | 402 | 44 | 288 |

No row loses a report of the row above. The shared sinks and the code forms have the largest effect. The programs were written
for these changes, so their column shows what each change covers and is no measure of how often code has such forms. The 14
programs without a flow are silent in all rows. The repair 4, the queries in memory and the limits of a run are in all rows.
The numbers are of a sample that the development used; the full run gives those of the benchmark.

## Checks

- **10 vulnerable cases**, the first Graph.js+ on `--pldi` (51a0ffa) as the goal: both find 16 of 19 labelled sinks, with
  398 and 402 reports by file, line and class. The time was 2474 s on two CPUs and 940 s on one.
- **18 benign cases:** 2 false positives with both, by the rule of `evaluation-pipeline/misc/score.sql`, in
  detect-libc@2.1.2, whose `lib/filesystem.js` opens a path that another file passes to it as a constant. 53 and 44 reports.
  fs-extra gives 15 of the 53: it calls graceful-fs, which is no sink without the option.
- **40 more benign cases**, drawn at random after the repairs 5 to 9, 20 of them among those that import fs, child_process or
  vm: 65 reports and 13 false positives in 123 files, the same before and after these repairs.
- **Positions:** the rewriting keeps the positions of the file. With the parser of 51a0ffa, 21553 calls of functions of the
  shared list had the position of the call in the file, in 1033 `.js` files with a labelled sink and 3754 random
  files of the other types.
- **`--new`:** of 80 graphs of files and packages, 67 are the same byte for byte as those of 0357976, 12 end with the same
  error, and one ran out of time.

## Limits

- The value that a callback returns does not reach the result of the call: `map(() => x)`, `replace(a, () => x)`,
  `new Promise(resolve => resolve(x))`; nor do the values of a generator.
- An object that is created with `{ dir: null }` and gets the property in another function.
- A function that is kept in a property and called elsewhere (`this._spawn`, `api.fs.readFile`).
- `fs.readSync` into a buffer; the methods of `FileHandle` and `Session` as sinks.
- The parser runs out of time on files with large graphs, mostly bundles over 500 KB, and on a few small ones
  (adm-zip's `methods/inflater.js`).
- Every parameter is a source, so a constant that another file passes is one as well.
