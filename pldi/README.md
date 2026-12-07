# Graph.js: A Static Vulnerability Scanner for _npm_ packages

Graph.js is a static vulnerability scanner specialized in analyzing _npm_
packages and detecting taint-style and prototype pollution vulnerabilities.

- Currently, detects 4 types of vulnerabilities:
    - _Path Traversal_ (CWE-22);
    - _Command Injection_ (CWE-94);
    - _Code Execution_ (CWE-78);
    - _Prototype Pollution_ (CWE-1321).
- Our evaluation on two curated datasets ([VulcaN](https://ieeexplore.ieee.org/document/10168679); [SecBench](https://ieeexplore.ieee.org/document/10172577)) shows that it significantly
  outperforms ODGen, the state-of-the-art tool, with lower false negatives and shorter analysis time.

---

## Tool Installation

Graph.js generates a graph using [npm](https://www.npmjs.com/)/[node](https://nodejs.org/en) and uses [Neo4j](https://neo4j.com/) to query the graph. <br>
This last component can be executed in a docker container (easier setup) or locally.

#### Requirements
- [Node](https://nodejs.org/en) (v21.6.1).
- [Python3](https://www.python.org/downloads/).
- **Option 1 (Local queries)**: [Neo4j v5](https://neo4j.com/). Instructions: https://neo4j.com/docs/operations-manual/current/installation/linux/
- **Option 2 (Docker)**: [Docker](https://www.docker.com/). 
---

## Usage

Graph.js provides a command-line interface. Run it with **-h** for a short description.

```console
Usage: python3 graphjs.py [-h] -f FILE [-o OUTPUT] [-s] [-d] [-e]

Options:
  -h, --help                   Show this help message and exit
  -f FILE, --file FILE          Path to JavaScript file (.js) or directory containing JavaScript files for analysis.
  -o OUTPUT, --output OUTPUT   Path to store all output files.
  -s, --silent                 Silent mode - no console and graph output.
  -d, --docker                 Query mode - executes neo4j in a docker container instead of running locally.
```

By default, all the results are stored in the parent folder of the file being analyzed, with the following structure:

```
results
├── graph
│   ├── graph_stats.json (stores some metrics)
│   ├── nodes.csv (csv file of the graph nodes)
│   ├── rels.csv (csv file of the graph relationships)
│   └── normalized.js (normalized code)
└── taint_summary_detection.json (detection results)
```


#### Run 
- Execute inside the root folder
- If first time, execute the setup (`./setup.sh`)
- To run with docker:
  - Have docker service running
  - Use flag **-d**
- To run locally, disable neo4j authentication:
  - Find the location of the neo4j.conf file (Run ```neo4j console```) 
  - Run ```echo dbms.security.auth_enabled=false >> <neo4j.conf_path>```

```bash
python3 graphjs.py -f <file_to_analyze> -s [-d]
```

---

### Graph.js phases

#### 1. Build the code property graph (representation of source code)

This stage builds the code property graph of the program to be analyzed, a graph-based data structure that coalesces into the same representation the abstract syntax tree, control flow graph, and data dependency graph of the given program.

The code for the code property graph is in the [parser](./parser) folder.

This step outputs:
- Normalized javascript file of the program
- Graph outputs (svg and/or csv)
- Graph metrics (graph_stats.json)

#### 2. Query the graph

This stage queries the graphs to capture vulnerable code patterns, e.g. a data dependency paths connecting unreliable sources to dangerous sinks.

The code for the queries is in the [detection](./detection) folder.

This step uses the graph csv output and produces a summary file (*taint_summary.json*) with the detection results.


### Generate only the graph

- Execute inside the *parser* folder

```bash
npm start -- -f <file_to_be_analyzed> [options]
```

#### Program options

| Description                                                	 |    Flag       	     |    Default      	    | Required 	 | Requires 	 |
|--------------------------------------------------------------|:-------------------:|:--------------------:|------------|------------|
| JavaScript file to be analyzed                             	 | -f <filename>     	 | -                  	 | Yes      	 | -        	 |
| Location of the configuration file                         	 | -c <filename>     	 | _'../config.json'_ 	 | No       	 | -        	 |
| Location of the normalized file                            	 | -o <filename>     	 | -                  	 | No       	 | -        	 |
| Location of the graph output directory (csv and svg files) 	 | -g <directory>    	 | _'src/graphs/'_    	 | No       	 | -        	 |
| Output the graph csv files                                 	 | --csv             	 | _false_            	 | No       	 | -        	 |
| Output the graph figure                                    	 | --graph           	 | _false_            	 | No       	 | -        	 |
| Set array of structures to ignore in graph figure          	 | --i=[AST, CFG...] 	 | _[]_               	 | No       	 | _graph_  	 |
| Set array of functions to ignore in graph figure           	 | --if=[...]        	 | _[]_               	 | No       	 | _graph_  	 |
| Show the code in each statement in graph figure            	 | --sc              	 | _false_            	 | No       	 | _graph_  	 |
| Silent mode (not verbose)                                  	 | --silent          	 | _false_            	 | No       	 | -        	 |
