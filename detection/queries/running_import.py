import os

from .precheck import read_csv

ROWS = 5000  # per transaction


def import_graph(session, graph_dir):
    """
    Replaces the graph of a running Neo4j by the CSV files of graph_dir, with the nodes, labels and properties that
    `neo4j-admin database import` gives them: the last column is the label, every property a string, an empty field no
    property; the first of two nodes with the same Id counts, and a relationship without its nodes is left out.
    """
    def rows(name):
        path = os.path.join(graph_dir, name)
        with open(path, encoding="utf-8") as f:
            return f.readline().rstrip("\n").split("¿"), read_csv(path)

    def run(query, groups):
        for label, items in groups.items():
            for i in range(0, len(items), ROWS):
                session.run(query.replace("LABEL", f"`{label}`"), rows=items[i:i + ROWS]).consume()

    session.run(f"MATCH (n) CALL {{ WITH n DETACH DELETE n }} IN TRANSACTIONS OF {ROWS} ROWS").consume()
    # the label Node is only for the index
    session.run("CREATE INDEX node_id IF NOT EXISTS FOR (n:Node) ON (n.Id)").consume()
    session.run("CALL db.awaitIndexes()").consume()

    header, nodes = rows("nodes.csv")
    groups, seen = {}, set()
    for row in nodes:
        if row[0] not in seen:
            seen.add(row[0])
            properties = {name: value for name, value in zip(header[1:-1], row[1:-1]) if value != ""}
            groups.setdefault(row[-1], []).append({"Id": row[0], **properties})
    run("UNWIND $rows AS row CREATE (n:Node:LABEL) SET n = row", groups)

    header, rels = rows("rels.csv")
    groups = {}
    for row in rels:
        properties = {name: value for name, value in zip(header[3:], row[3:]) if value != ""}
        groups.setdefault(row[2], []).append({"start": row[0], "end": row[1], "properties": properties})
    run("UNWIND $rows AS row MATCH (a:Node {Id: row.start}), (b:Node {Id: row.end}) "
        "CREATE (a)-[r:LABEL]->(b) SET r = row.properties", groups)
