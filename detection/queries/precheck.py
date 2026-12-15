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
    Whether the bottom_up_greedy queries of injection.py and proto_pollution.py can give a detection for the graph of
    graph_path: False when the edges that they require are missing. True as well for CSV files that read_csv doesn't read.
    """
    nodes = read_csv(os.path.join(graph_path, "nodes.csv"))
    rels = read_csv(os.path.join(graph_path, "rels.csv"))
    if nodes is None or rels is None:
        return True
    label = {row[0]: row[-1] for row in nodes}
    if len(label) != len(nodes):
        return True

    edges = {}  # the PDG edges of each node: (end node, RelationType, IdentifierName)
    params = set()  # (:VariableDeclarator)-[:REF {param}]->(:PDG_OBJECT)
    sources = set()  # confirm_vulnerability: a path counts when it leads back to a parameter with a TAINT edge
    for start, end, rel_label, rel_type, name, *_ in rels:
        if start not in label or end not in label:
            continue
        if rel_label == "PDG":
            edges.setdefault(start, []).append((end, rel_type, name))
            if rel_type == "TAINT":
                sources.add(end)
        elif rel_label == "REF" and rel_type == "param" and label[end] == "PDG_OBJECT":
            params.add(end)
    if not sources:
        return False

    # injection: (param)-[:PDG*1..]->(:TAINT_SINK), without the condition on ARG edges
    seen, todo = set(), list(params)
    while todo:
        for end, _, _ in edges.get(todo.pop(), ()):
            if end not in seen:
                if label[end] == "TAINT_SINK":
                    return True
                seen.add(end)
                todo.append(end)

    # prototype pollution, common to the four patterns: ()-[NV *]->(nv_sub_obj)-[SO *]->(property) with
    # (property2)-[DEP]->(nv_sub_obj) and (value)-[DEP]->(property), where property2 and value are tainted parameters
    # or reached from one (is_tainted)
    written = {end for out in edges.values() for end, rel_type, name in out if rel_type == "NV" and name == "*"}
    tainted = {end for n in seen | params | sources for end, rel_type, _ in edges.get(n, ()) if rel_type == "DEP"}
    return any(rel_type == "SO" and name == "*" and end in tainted
               for n in written & tainted for end, rel_type, name in edges.get(n, ()))
