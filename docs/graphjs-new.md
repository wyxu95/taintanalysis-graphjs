# How the authors' newest version ends on the benchmark

`graphjs --new` is formalsec/graphjs 41badf5 in package mode: the parser starts at the `main` file of the package and follows
`require`. It keeps the errors of the published code. Its full run is graphjs-new-full-2026-12-15 (commit 0357976, 1278
cases, 3600 s per case).

| cases | end |
|---|---|
| 703 | a graph |
| 352 | an error |
| 118 | an empty graph: in 111, the first error in the log is a syntax error of esprima |
| 82 | no entry: no `main` and no `index.js`. The script appends `lib/index.js`, `src/index.js` and `dist/index.js` to the path before, so it doesn't find them |
| 23 | 3600 s are over |

So 575 of the 1278 cases (45%) end without a result of the queries. 7 cases have several packages and starts; they count once,
with the best end.

## Places of the errors

| cases | place in `parser/src` | error |
|---|---|---|
| 205 | `utils/multifile.ts:217`, `retrieveFunctionGraph` | `result[property]` of undefined: the called function is not in the exports that the parser found |
| 95 | `parser.ts:126`, `traverse` | `params[index + 1].identifier` of undefined: a function of another file is called with an argument that it has no parameter for |
| 33 | `parser.ts:91`, `traverse` | the entry file does not exist: `main` is a folder (12) or has another extension (6), as the script appends `.js`, or the file is not in the package (15) |
| 13 | `utils/multifile.ts:131`, `constructExportedObject` | a property of `undefined` is set: the value of `module.exports` was not resolved |
| 2 | `utils/multifile.ts`, `findOtherProperties` | the stack is full |
| 2 | `graphjs`, `get_index_file` | package.json starts with a byte order mark |
| 1 | `utils/multifile.ts`, `findCorrespondingFile` | invalid array length |
| 1 | `traverse/graph/graph.ts`, `addEdge` | the map of the edges is full |

316 of the 352 are in the code that links the files of a package: `multifile.ts` and `parser.ts:126`. In 139 cases esprima
rejected one of the files before the error; the parser prints that and goes on.

Method: `count_new_ends.py <run>`. The place is the one of the uncaught error, the last one in the log.

`--plus` is built on the PLDI version, which analyzes each file on its own and has no code that links files.
