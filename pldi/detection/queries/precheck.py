import os


def unquote(field):
    """The text of a quoted CSV field, None when it is not well formed."""
    inner = field[1:-1]
    if len(field) > 1 and field[-1] == '"' and '"' not in inner.replace('""', ''):
        return inner.replace('""', '"')
    return None


def read_csv(path):
    """The rows of nodes.csv or rels.csv without the header, None when one is not a line with a field per column."""
    with open(path, encoding="utf-8", newline="") as f:
        text = f.read()
    if "\r" in text:
        return None
    header, *lines = text.split("\n")[:-1]
    rows = []
    for line in lines:
        row = [unquote(x) if x[:1] == '"' else x for x in line.split("¿")]
        if len(row) != header.count("¿") + 1 or None in row:
            return None
        rows.append(row)
    return rows


def may_match(graph_path):
    """
    Whether the injection query (injection.py) or the first prototype pollution query (proto_pollution.py,
    check_lookup_pattern; the others run on its results) can match in the graph of graph_path: False when the edges
    that they require are missing, so that both give no result. True as well for CSV files that read_csv doesn't read.
    """
    nodes = read_csv(os.path.join(graph_path, "nodes.csv"))
    rels = read_csv(os.path.join(graph_path, "rels.csv"))
    if nodes is None or rels is None:
        return True
    label = {row[0]: row[-1] for row in nodes}
    if len(label) != len(nodes):
        return True

    edges = {}  # the PDG edges of each node: (end node, RelationType, IdentifierName)
    for start, end, rel_label, rel_type, name, *_ in rels:
        if rel_label == "PDG" and start in label and end in label:
            edges.setdefault(start, []).append((end, rel_type, name))

    def targets(node, rel_type, name=None):
        return {e for e, t, n in edges.get(node, ()) if t == rel_type and name in (None, n)}

    def reachable(nodes, rel_type=None):  # from the nodes by one or more edges
        seen, todo = set(), list(nodes)
        while todo:
            for e, t, _ in edges.get(todo.pop(), ()):
                if e not in seen and rel_type in (None, t):
                    seen.add(e)
                    todo.append(e)
        return seen

    # (:TAINT_SOURCE)-[TAINT]->(:PDG_OBJECT)-[:PDG*1..]->(:TAINT_SINK)
    params = {p for n in label if label[n] == "TAINT_SOURCE" for p in targets(n, "TAINT") if label[p] == "PDG_OBJECT"}
    if any(label[n] == "TAINT_SINK" for n in reachable(params)):
        return True

    # ()-[SO *]->(sub_obj)-[ARG*0..]->()-[NV *]->(nv_sub_obj)-[SO *]->()
    sub_objs = {e for n in edges for e in targets(n, "SO", "*")}
    sub_objs |= reachable(sub_objs, "ARG")
    return any(targets(nv, "SO", "*") for n in sub_objs for nv in targets(n, "NV", "*"))
