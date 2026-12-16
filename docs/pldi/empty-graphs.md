# Files that the PLDI 2024 artifact's Graph.js does not analyze

Graph.js parses JavaScript with esprima 4.0.1, which knows the syntax up to ES2017. When it can't parse a file, its
parser prints the error, writes an empty graph and ends normally, so Graph.js reports no detections with exit code 0.

## Count

The full run graphjs-full-2026-12-14 of the benchmark, 1278 cases, with Graph.js a662880 (`--pldi`, each `.js` file outside
node_modules). 33 cases have no such file.

| | |
|---|---|
| files with exit code 0 | 88461 |
| with an empty graph | 33453 (37.8%) |
| of these, rejected by esprima with a syntax error | 32972 (98.6%) |
| cases with such a file | 435 of 1245 |
| cases where every file is one | 70 |

Another 69 files ended with exit code 1, and 105 reached the time limit of 300 s.

The files are in few cases: the 21 versions of openclaw have 34364 of the 88461 files and 20287 of the 33453 empty graphs.
Without them the share is 24.3%.

Method: `count_empty_graphs.py <run> <packages>`. A file counts when `exits.txt` has exit code 0 for it, its `nodes.csv`
holds only the header, and the file itself is not blank. The reason is the first error in the log of the file.

## Reasons

| files | reason |
|---|---|
| 32972 | esprima gives a syntax error |
| 281 | `Cannot read properties of null (reading 'type')` |
| 94 | `Unknown type ObjectPattern to normalize` |
| 91 | `Maximum call stack size exceeded` |
| 15 | other errors of the parser |

The most frequent tokens at the syntax errors are `.` (12039 files), `?` (7900), `...` (4369), `{` (2918) and `=` (1515). In
the sample of 300 files of 2026-12-15, the forms were optional chaining (`?.`), object rest and spread, class fields and
private names, `??`, `catch` without a binding, `import()`, and JSX.

`--plus` (README.md) parses these files with `@babel/parser`; `--new` rejects them as well.
