import argparse
import os.path
import shutil
import sys

import detection.neo4j_import.neo4j_management as neo4j_management
import detection.neo4j_import.utils.timers as timers
import detection.run as detection
import detection.in_memory as in_memory
import detection.queries.my_utils.utils as query_utils
import detection.queries.precheck as precheck
import detection.utils as utils
import constants

# MDG generator location
mdg_generator_path = constants.MDG_PATH
# Default results location
graphjs_results = constants.DEFAULT_RESULTS_PATH
# MDG parser main location (parent folder)
parser_main_path = constants.PARSER_PATH


def add_arguments(parser: argparse.ArgumentParser) -> None:
    
    # File path
    parser.add_argument("-f", "--file", type=str, required=True,
                        help="Path to JavaScript file (.js) or directory containing JavaScript files for analysis.")
    # Output path
    parser.add_argument("-o", "--output", type=str,
                        help="Path to store all output files.")
    # Silent mode
    parser.add_argument("-s", "--silent", action="store_true",
                        help="Silent mode - does not save graph .svg.")
    # Local or containerized mode (neo4j queries)
    parser.add_argument("-d", "--docker", action="store_true",
                        help="Query mode - executes neo4j in a docker container instead of running locally.")
    # Graph.js+
    parser.add_argument("--plus", action="store_true",
                        help="Analyze syntax after ES2017, ES modules and await, and run the queries without Neo4j.")
    # Sources and sinks
    parser.add_argument("--config", type=os.path.abspath, default=constants.CONFIG_FILE,
                        help="Path to the configuration file with the sources and sinks, for --plus.")


def parse_arguments():
    parser: argparse.ArgumentParser = argparse.ArgumentParser()
    add_arguments(parser)
    return parser.parse_args()


def check_arguments(file_path, output_path, graph_output, run_output):
    # Check if input file exists
    if not os.path.exists(file_path):
        sys.exit(f"Input file doesn't exist: ${file_path}")
    # Clean previous output files
    if os.path.exists(output_path):
        for item in os.listdir(output_path):
            item_path = os.path.join(output_path, item)
            if os.path.isfile(item_path):
                os.remove(item_path)
            elif os.path.isdir(item_path):
                shutil.rmtree(item_path)
    else:
        os.makedirs(output_path)  # Create output folder
    os.mkdir(graph_output)  # Create graph output folder
    os.mkdir(run_output)  # Create run output folder (neo4j stats)


def build_graphjs_cmd(file_path, graph_output, silent=True, plus_config=None):
    # os.system(f"tsc --project {parser_main_path}")  # Make sure graphjs is in the latest compiled version
    abs_input_file = os.path.abspath(file_path)  # Get absolute input file
    if plus_config:
        # a stack of 7 of the 8 MB that the system gives (1 MB without it), and a heap that ends only this file's run when
        # a case may take 10 GB
        return ["node", f"--stack-size=7000 --max-old-space-size=8000 {mdg_generator_path} -f {abs_input_file} -o {graph_output} --csv --silent --plus -c {plus_config}"]
    if silent:
        return ["node", f"{mdg_generator_path} -f {abs_input_file} -o {graph_output} --csv --silent"]
    else:
        return ["node", f"{mdg_generator_path} -f {abs_input_file} -o {graph_output} --csv --silent --graph --i=AST"]


def run_queries(file_path, graph_path, run_path, summary_path, time_path, docker_mode):
    if not precheck.may_match(graph_path):
        print("[INFO] The graph lacks the edges that the queries require: no vulnerabilities detected.")
        query_utils.save_output([], summary_path)
        query_utils.save_output([], f"{os.path.splitext(summary_path)[0]}_detection.json")
        return

    # Import MDG to Neo4j
    if docker_mode:
        neo4j_management.import_csv_docker(graph_path, run_path)
    else:
        neo4j_management.import_csv_local(graph_path, run_path)

    print("[STEP 2] Queries: Imported")

    # Perform graph traversals
    print("[STEP 3] Queries: Traversing Graph...")
    detection.traverse_graph(file_path,
                             summary_path,
                             time_path)


def run_graph_js(file_path, output_path, docker_mode=False, silent=True, plus_config=None):
    # Get absolute paths
    file_path = os.path.abspath(file_path)
    # Generate default output path
    if output_path is None:
        output_path = os.path.join(os.path.dirname(os.path.dirname(file_path)), "tool_outputs/graphjs")
        print(file_path, output_path)
    else:
        output_path = os.path.abspath(output_path)
    graph_output = os.path.join(output_path, "graph")
    run_output = os.path.join(output_path, "run")
    time_output = os.path.join(run_output, "time_stats.txt")
    summary_path = os.path.join(output_path, "taint_summary.json")
    check_arguments(file_path, output_path, graph_output, run_output)

    # Build MDG
    graphjs_cmd = build_graphjs_cmd(file_path, graph_output, silent, plus_config)
    print("[STEP 1] MDG: Generating...")
    start_time = timers.start_timer()
    utils.launch_process(graphjs_cmd[0], graphjs_cmd[1])
    timers.stop_timer(start_time, "graph", time_output)
    print("[STEP 1] MDG: Completed.")

    if plus_config:
        in_memory.detect(file_path, graph_output, summary_path, plus_config)
        return

    # Execute Graph Traversals (Queries)
    print("[STEP 2] Queries: Importing the graph...")
    run_queries(file_path, graph_output, run_output, summary_path, time_output, docker_mode)
    print("[STEP 3] Queries: Completed.")


if __name__ == "__main__":
    # Parse arguments
    args = parse_arguments()
    run_graph_js(args.file, args.output, args.docker, args.silent, args.config if args.plus else None)
