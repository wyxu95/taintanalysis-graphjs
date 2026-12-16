#!/usr/bin/env python3
"""
Counts the files for which the PLDI 2024 artifact's Graph.js ended with exit code 0 and an empty graph, in a run of the
benchmark's evaluation pipeline (misc/graphjs_wrapper.py):

    count_empty_graphs.py <result folder of the run> <folder with the cases, unified/<letter>/<case>/package>

A file counts when exits.txt has "exit 0" for it, its graph/nodes.csv(.gz) has no line after the header, and the file
itself is not blank. Only finished cases count (those with taint.sarif). The reason is the first error in the log of the
file.
"""
import collections
import glob
import gzip
import os
import re
import sys

run, packages = sys.argv[1:]
files, empty, cases, empty_cases, only_empty = 0, 0, 0, 0, 0
reasons = collections.Counter()
for exits in glob.glob(os.path.join(glob.escape(run), "*", "0", "exits.txt")):
    result = os.path.dirname(exits)
    if not os.path.exists(f"{result}/taint.sarif"):
        continue
    package = os.path.join(packages, os.path.basename(os.path.dirname(result)).replace("$", "/"), "package")
    n = e = 0
    for file in re.findall(r"^exit 0 (.*)$", open(exits).read(), re.M):
        nodes = f"{result}/graphjs/{file}_graphjs/graph/nodes.csv"
        if os.path.exists(f"{nodes}.gz"):
            lines = gzip.open(f"{nodes}.gz", "rb").read().count(b"\n")
        else:
            lines = open(nodes, "rb").read().count(b"\n")
        n += 1
        if lines == 1 and open(f"{package}/{file}", "rb").read().strip():
            e += 1
            error = re.search(r"^Error: (.*)$", open(f"{result}/graphjs/{file}_graphjs.log", errors="replace").read(), re.M)
            error = error[1] if error else "no error"
            reasons["esprima: a syntax error" if re.match(r"Error: Line \d+:", error) else error] += 1
    cases += 1
    files += n
    empty += e
    empty_cases += e > 0
    only_empty += 0 < n == e
print(f"{cases} finished cases, {files} files with exit code 0")
print(f"{empty} of them have an empty graph ({100 * empty / max(files, 1):.1f}%), in {empty_cases} cases; "
      f"in {only_empty} cases every file has one")
for reason, count in reasons.most_common():
    print(f"{count:6} {reason}")
