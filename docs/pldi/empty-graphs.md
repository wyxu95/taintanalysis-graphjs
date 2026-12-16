# Files that the PLDI 2024 artifact's Graph.js does not analyze

Graph.js parses JavaScript with esprima 4.0.1, which knows the syntax up to ES2017. When it can't parse a file, its
parser prints the error, writes an empty graph and ends normally, so Graph.js reports no detections with exit code 0.

## Count

Run graphjs-full-2026-12-14 of the benchmark (commit 5abc3eadda, 1278 cases), Graph.js 90f86e5, as it stood on
2026-12-15 with 151 finished cases that have files:

| | |
|---|---|
| files with exit code 0 | 4942 |
| with an empty graph | 1587 (32.1%) |
| cases with such a file | 60 |
| cases where every file is one | 11 |

Method: `count_empty_graphs.py <run> <packages>`. A file counts when `exits.txt` has exit code 0 for it, its `nodes.csv`
holds only the header, and the file itself is not blank.

The finished cases are the first ones by name, and most of these files are in a few applications (9router 261,
agentic-flow 208, anything-llm@99b6ded 162). The share of the full dataset is to be counted when a full run has finished.

## Reasons

In a random sample of 300 of the 1587 files, esprima rejects about 95%. The most frequent ones are optional chaining
(`?.`), object rest and spread, class fields and private names, `??`, `catch` without a binding, `import()`, and JSX.
The rest fails in a later step of the parser, mostly with "Maximum call stack size exceeded".

`--plus` (README.md) parses these files with `@babel/parser`; `--new` rejects them as well.
