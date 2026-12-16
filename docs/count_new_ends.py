#!/usr/bin/env python3
"""
Counts how the authors' newest version (graphjs --new, package mode) ended in a run of the benchmark's evaluation pipeline,
and the places of its errors:

    count_new_ends.py <result folder of the run>

The place of an error is the one of the uncaught error, the last in the log. The parser catches others, such as a syntax
error in one of the files, prints them and goes on.
"""
import collections
import glob
import json
import os
import re
import sys

ends, places = collections.Counter(), collections.Counter()
for result in glob.glob(os.path.join(glob.escape(sys.argv[1]), "*", "0")):
    d = json.load(open(f"{result}/diagnostics-taint.json"))
    ends["a graph" if d["modules"] else "60 minutes are over" if d["notReachedFiles"] else "an error" if d["crashedFiles"]
         else "an empty graph" if d["rejectedFiles"] else "no entry"] += 1
    for log in glob.glob(f"{glob.escape(result)}/graphjs/**/*_graphjs.log", recursive=True) if d["crashedFiles"] else []:
        text = open(log, errors="replace").read().replace("\\n", "\n")
        errors = re.split(r"^(?:b['\"])?(?:/\S+|node:\S+):\d+\n.*\n\s*\^+\n", text, flags=re.M)
        frames = re.findall(r"^\s+at (?:.*/)?(parser/built/[^:]+:\d+)", errors[-1], re.M)
        if len(errors) > 1 and frames:
            places[frames[0]] += 1
        elif "JSONDecodeError" in text:
            places["graphjs: package.json"] += 1
for counts in (ends, places):
    print(sum(counts.values()))
    for name, count in counts.most_common():
        print(f"{count:6} {name}")
