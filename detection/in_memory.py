"""
--plus: the queries of injection.py and bottom_up_greedy/proto_pollution.py on the graph's CSV files, in memory.

The queries ask for every path between two nodes, whose number grows exponentially with the graph, and only use that there
is one. Here it is a search of the graph, in linear time and without Neo4j. The parameters of all functions are sources
(query.py, confirm_vulnerability), so a path from a parameter counts.
"""
import json
import os
from collections import defaultdict

from .queries.my_utils import utils
from .queries.precheck import read_csv


class Graph:
    def __init__(self, graph_dir):
        self.label, self.name, self.location = {}, {}, {}
        for row in read_csv(os.path.join(graph_dir, "nodes.csv")):
            self.label[row[0]], self.name[row[0]], self.location[row[0]] = row[-1], row[4], row[7]
        self.out, self.into = defaultdict(list), defaultdict(list)  # node: [(edge label, type, name, other node)]
        for start, end, label, rel_type, name, *_ in read_csv(os.path.join(graph_dir, "rels.csv")):
            if start in self.label and end in self.label:
                self.out[start].append((label, rel_type, name, end))
                self.into[end].append((label, rel_type, name, start))
        self.valid = set()  # the names of the arguments of a call that reach its result: (call, name)
        self.mark_valid_arguments()
        # process_cg: the parameters and the other sources
        self.sources = {e for n in self.label if self.label[n] == "TAINT_SOURCE"
                        for e in self.targets(n, "PDG", "TAINT") if self.label[e] == "PDG_OBJECT"}
        self.tainted = self.reachable(self.sources)

    def targets(self, node, label, rel_type=None, name=None):
        return [e for lb, t, n, e in self.out[node] if lb == label and rel_type in (None, t) and name in (None, n)]

    def origins(self, node, label, rel_type=None, name=None):
        return [e for lb, t, n, e in self.into[node] if lb == label and rel_type in (None, t) and name in (None, n)]

    def passes(self, rel_type, name, end):
        """NOT edge.RelationType = "ARG" OR edge.valid = true"""
        return rel_type != "ARG" or name in ("this", "undefined") or (end, name) in self.valid

    def reachable(self, nodes):
        """The nodes, and those that a path of PDG edges connects to them."""
        seen, todo = set(nodes), list(nodes)
        while todo:
            for label, rel_type, name, end in self.out[todo.pop()]:
                if label == "PDG" and end not in seen and self.passes(rel_type, name, end):
                    seen.add(end)
                    todo.append(end)
        return seen

    def mark_valid_arguments(self):
        """
        process_cg: an argument counts when the parameter of its name reaches a PDG_RETURN, or, which the Cypher query
        misses, a property of the object that is returned: return { path: parameter }.
        """
        parameters = {}  # call: the parameters of the functions that it calls, by name
        for call in self.label:
            if self.label[call] == "PDG_CALL":
                parameters[call] = {self.name[p]: p for f in self.targets(call, "CG") if self.label[f] == "VariableDeclarator"
                                    for p in self.targets(f, "REF") if self.label[p] == "PDG_OBJECT"}
        changed = True
        while changed:  # a call in a function can make the parameters of that function reach its result
            seen = {n for n in self.label if self.label[n] == "PDG_RETURN"}
            todo = list(seen)
            while todo:
                node = todo.pop()
                before = [e for label, rel_type, name, e in self.into[node] if label == "PDG" and self.passes(rel_type, name, node)]
                for other in before + self.targets(node, "PDG", "SO"):
                    if other not in seen:
                        seen.add(other)
                        todo.append(other)
            valid = {(call, name) for call, names in parameters.items() for name, p in names.items() if p in seen}
            changed = not valid <= self.valid
            self.valid |= valid

    def injections(self):
        """(sink name, statement, node of the statement with a location) of each sink that a source reaches"""
        for sink in self.tainted:
            if self.label[sink] == "TAINT_SINK":
                for statement in self.origins(sink, "SINK"):
                    for node in self.targets(statement, "AST"):
                        yield self.name[sink], statement, node

    def lookups(self):
        """check_lookup_pattern: {(obj, property1, property2, value, property)}"""
        writes = [(a, b) for a in self.label for b in self.targets(a, "PDG", "NV", "*")]  # (object, nv_sub_obj)
        parameters = defaultdict(set)  # connect_arg_to_param: parameter: the arguments
        for call in self.label:
            if self.label[call] == "PDG_CALL" and writes:
                for _, _, name, arg in self.into[call]:
                    if name and self.label[arg] == "PDG_OBJECT":
                        for function in self.targets(call, "CG"):
                            for p in self.targets(function, "REF"):
                                if self.name[p] == name and self.label[p] == "PDG_OBJECT":
                                    parameters[p].add(arg)

        def arguments(node):  # sub_obj -[:PARAMETER*1..]-> node
            seen, todo = set(), [node]
            while todo:
                for arg in parameters[todo.pop()] - seen:
                    seen.add(arg)
                    todo.append(arg)
            return seen

        def conditional(node):  # node = a || b
            return any(self.label[s] == "ExpressionStatement" and any(
                self.label[a] == "AssignmentExpression" and any(
                    self.label[r] == "LogicalExpression" for r in self.targets(a, "AST", "right"))
                for a in self.targets(s, "AST", "expression")) for s in self.origins(node, "REF", "obj"))

        found = set()
        for written, nv_sub_obj in writes:
            properties2 = self.origins(nv_sub_obj, "PDG", "DEP")
            for prop in self.targets(nv_sub_obj, "PDG", "SO", "*"):
                values = self.origins(prop, "PDG", "DEP")
                first = {written} | arguments(written)
                if conditional(written):
                    first |= set(self.origins(written, "PDG", "DEP"))
                pairs = {(obj, property1) for sub_obj in first for obj in self.origins(sub_obj, "PDG", "SO", "*")
                         for property1 in self.origins(sub_obj, "PDG", "DEP")}
                pairs |= {(obj, obj) for obj in self.origins(written, "PDG", "SO")}
                found |= {(*pair, property2, value, prop) for pair in pairs for property2 in properties2 for value in values}
        return found

    def pollutions(self):
        """The statement that writes the property, for each pattern whose names and value are tainted"""
        for _, property1, property2, value, prop in self.lookups():
            if {property1, property2, value} <= self.tainted:
                yield from self.origins(prop, "REF")[:1]


def detect(graph_dir, taint_summary_output, config_path):
    config = utils.read_config(config_path)
    detections = []

    def add(location, vuln_type, statement):
        if not location:
            return
        place = json.loads(location)
        line = place["start"]["line"]
        detection = {"filename": place["fname"], "vuln_type": vuln_type, "sink": utils.get_code_line_from_file(place["fname"], line),
                     "sink_lineno": line, "sink_function": statement}
        if detection not in detections:
            detections.append(detection)

    graph = Graph(graph_dir)
    for sink, statement, node in graph.injections():
        add(graph.location[node], utils.get_injection_type(sink, config), statement)
    for statement in graph.pollutions():
        add(graph.location[statement], "prototype-pollution", statement)
    detections.sort(key=lambda d: (d["sink_lineno"], d["vuln_type"] or "", int(d["sink_function"])))
    print(f"[INFO] Detected {len(detections)} vulnerabilities.")

    utils.save_output(detections, taint_summary_output)
    summary = []
    for d in detections:
        d = {k: v for k, v in d.items() if k != "sink_function"}
        if d not in summary:
            summary.append(d)
    utils.save_output(summary, f"{os.path.splitext(taint_summary_output)[0]}_detection.json")
