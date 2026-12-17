#!/usr/bin/env python3
"""
Runs `graphjs --plus` on the small programs of forms.json, each with one sink. "expected" is "report", "nothing" (no source
reaches the sink), or a known limit: "missed" (no report) and "false alarm" (a report without a flow). The config: the published one, the native sinks and sources used here.
"""
import json
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
HOME = os.path.dirname(os.path.dirname(HERE))

forms = json.load(open(f"{HERE}/forms.json"))
wrong = 0
for group, programs in forms.items():
    for name, form in programs.items():
        with tempfile.TemporaryDirectory() as folder:
            with open(f"{folder}/t.js", "w") as f:
                f.write("\n".join(form["code"]) + "\n")
            run = subprocess.run([sys.executable, f"{HOME}/graphjs", "--plus", "--config", f"{HERE}/config.json",
                                  "-f", f"{folder}/t.js", "-o", f"{folder}/out", "-s"], capture_output=True, text=True)
            detections = json.load(open(f"{folder}/out/taint_summary_detection.json")) if run.returncode == 0 else None
        if detections is None or bool(detections) != (form["expected"] in ("report", "false alarm")):
            wrong += 1
            print(f"{group}: {name}: expected {form['expected']}, got {detections}")
print(f"{sum(map(len, forms.values()))} programs, {wrong} not as expected")
sys.exit(wrong > 0)
