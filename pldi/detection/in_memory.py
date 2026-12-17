"""
--plus: the queries of injection.py and proto_pollution.py on the graph's CSV files, in memory.

The queries ask for every path between two nodes, whose number grows exponentially with the graph, and only use that there
is one. Here it is a search of the graph, in linear time and without Neo4j, with the same conditions.
"""
import json
import os
from collections import defaultdict

from .queries.my_utils import utils
from .queries.precheck import read_csv

TAINT_STEPS = ("SO", "ARG", "DEP")  # the edges of check_taint_key, check_tainted_assignment and check_taint_sub_key


class Graph:
    def __init__(self, graph_dir):
        self.label, self.name, self.location = {}, {}, {}
        for node, _, _, name, _, _, location, _, label in read_csv(os.path.join(graph_dir, "nodes.csv")):
            self.label[node], self.name[node], self.location[node] = label, name, location
        self.out, self.into = defaultdict(list), defaultdict(list)  # node: [(edge label, type, name, other node)]
        for start, end, label, rel_type, name, *_ in read_csv(os.path.join(graph_dir, "rels.csv")):
            if start in self.label and end in self.label:
                self.out[start].append((label, rel_type, name, end))
                self.into[end].append((label, rel_type, name, start))

    def targets(self, node, label, rel_type=None, name=None):
        return [e for lb, t, n, e in self.out[node] if lb == label and rel_type in (None, t) and name in (None, n)]

    def origins(self, node, label, rel_type=None, name=None):
        return [e for lb, t, n, e in self.into[node] if lb == label and rel_type in (None, t) and name in (None, n)]

    def reachable(self, nodes, rel_types=None):
        """The nodes that a path of one or more PDG edges connects to the nodes"""
        seen, todo = set(), list(nodes)
        while todo:
            for label, rel_type, _, end in self.out[todo.pop()]:
                if label == "PDG" and (rel_types is None or rel_type in rel_types) and end not in seen:
                    seen.add(end)
                    todo.append(end)
        return seen

    def tainted(self):
        """The objects with a TAINT edge: parameters and the other sources"""
        return {e for n in self.label if self.label[n] == "TAINT_SOURCE"
                for e in self.targets(n, "PDG", "TAINT") if self.label[e] == "PDG_OBJECT"}

    def injections(self):
        """(sink name, node of the statement with a location) of each sink that a source reaches"""
        sources = [s for s in self.tainted() if any(self.targets(cfg, "AST") for cfg in self.origins(s, "REF", "param"))]
        for sink in self.reachable(sources):
            if self.label[sink] == "TAINT_SINK":
                for statement in self.origins(sink, "SINK"):
                    for node in self.targets(statement, "AST"):
                        yield self.name[sink], node

    def pollutions(self):
        """The statement that writes the property: ()-[SO *]->(sub_obj)-[ARG*0..]->()-[NV *]->(nv_sub_obj)-[SO *]->(property)"""
        tainted = self.tainted()
        keys = self.reachable(tainted, TAINT_STEPS)
        for sub_obj in keys:
            if not self.origins(sub_obj, "PDG", "SO", "*"):
                continue
            for obj in {sub_obj} | self.reachable([sub_obj], ("ARG",)):
                for nv_sub_obj in self.targets(obj, "PDG", "NV", "*"):
                    if nv_sub_obj not in keys:
                        continue
                    for prop in self.targets(nv_sub_obj, "PDG", "SO", "*"):
                        if any(value in keys or value in tainted for value in self.origins(prop, "PDG", "DEP")):
                            yield from self.origins(prop, "REF")


def detect(source_file, graph_dir, taint_summary_output, config_path):
    config = utils.read_config(config_path)
    detections = set()
    graph = Graph(graph_dir)
    for sink, node in graph.injections():
        detections.add((graph.location[node], utils.get_injection_type(sink, config)))
    for statement in graph.pollutions():
        detections.add((graph.location[statement], "prototype-pollution"))
    lines = {(json.loads(location)["start"]["line"], vuln_type) for location, vuln_type in detections if location}
    result = [{"vuln_type": vuln_type, "sink": utils.get_code_line_from_file(source_file, line), "sink_lineno": line}
              for line, vuln_type in sorted(lines, key=lambda d: (d[0], d[1] or ""))]
    print(f"[INFO] Detected {len(result)} vulnerabilities.")
    utils.save_output(result, taint_summary_output)
    utils.save_output(result, f"{os.path.splitext(taint_summary_output)[0]}_detection.json")
