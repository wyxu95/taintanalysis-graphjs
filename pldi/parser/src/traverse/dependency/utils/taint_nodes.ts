import * as DependencyFactory from "../dep_factory";
import { type DependencyTracker } from "../structures/dependency_trackers";
import { type Config, type FunctionSink, type PackageSink } from "../../../utils/config_reader";
import { type Dependency } from "../dep_factory";
import { type GraphNode } from "../../graph/node";
import { getASTNode } from "../../../utils/utils";

export function checkIfSink(calleeName: string, functionName: string, context: number, node: GraphNode, deps: Dependency[], stmtId: number, config: Config, trackers: DependencyTracker): void {
    const callASTNode = getASTNode(node, "callee");

    // Check if function sink
    const sinkReference: string | undefined = trackers.getPossibleObjectContexts(functionName, context)
        .find(fc => trackers.checkVariableMap(fc) !== undefined);
    const functionSinkName = sinkReference ? trackers.checkVariableMap(sinkReference) ?? functionName : functionName;
    const functionSinks = config.functions.filter((s) => s.sink === functionSinkName);
    if (functionSinks.length > 0) {
        const sink = functionSinks.slice(-1)[0];
        addFunctionSinkNode(functionSinkName, sink, deps, stmtId, trackers)
        return;
    }

    // Check if package sink
    let sinkName: string = functionName;
    let packageName: string = calleeName;

    if (callASTNode.obj.type === "Identifier") {
        // sink reference checks if the function name is in fact a reference for another variable
        const sinkReference: string | undefined = trackers.getPossibleObjectContexts(functionName, context)
            .find(fc => trackers.checkVariableMap(fc) !== undefined);
        if (sinkReference) {
            const sinkVariableName: string | undefined = trackers.checkVariableMap(sinkReference)
            sinkName = sinkVariableName ? sinkVariableName.split('.')[1] : functionName;
            packageName = sinkVariableName?.split('.')[0] ?? "";
            if (config.plus && sinkVariableName) [packageName, sinkName] = splitName(sinkVariableName);
        }
    } else if (callASTNode.obj.type === "MemberExpression") {
        // sink reference checks if the function name is in fact a reference for another variable
        const sinkCalleeReference: string | undefined = trackers.getPossibleObjectContexts(functionName, context)
            .find(fc => trackers.checkVariableMap(fc) !== undefined);
        const sinkPackageReference: string | undefined = trackers.getPossibleObjectContexts(calleeName, context)
            .find(fc => trackers.checkVariableMap(fc) !== undefined);
        if (sinkCalleeReference) {
            sinkName = trackers.checkVariableMap(sinkCalleeReference) ?? functionName;
        }
        if (sinkPackageReference) {
            packageName = trackers.checkVariableMap(sinkPackageReference) ?? calleeName;
        }
    }

    const packageSinks: PackageSink[] = config.packagesSinks.filter((s) => s.sink === sinkName);
    if (packageSinks.length > 0) {
        const sink = packageSinks.slice(-1)[0];
        addPackageSinkNode(sinkName, packageName, sink, deps, stmtId, trackers)
    }
}

function addPackageSinkNode(sinkName: string, packageName: string, sink: PackageSink, dependencies: Dependency[], stmtId: number, trackers: DependencyTracker): void {
    // Check if the sink node already exists for this function
    const checkSink: number | undefined = trackers.graphCheckSinkNode(sinkName);

    const sinkNode: number = trackers.graphAddSinkNode(sinkName).id;

    // connect appropriate arguments to sink node, according to config
    let isSink = false

    const sinkArgs = sink.packages.find(p => p.package === packageName)?.args;
    dependencies.forEach(dep => {
        if (DependencyFactory.isDVar(dep) && dep.arg && sinkArgs?.includes(dep.arg)) {
            trackers.graphConnectToSinkNode(dep.source, dep.name, sinkNode);
            isSink = true
        }
    });

    isSink && trackers.graphCreateSinkEdge(stmtId, sinkNode, sinkName)
}

function addFunctionSinkNode(sinkName: string, sink: FunctionSink, dependencies: Dependency[], stmtId: number, trackers: DependencyTracker): void {
    // Check if the sink node already exists for this function
    const checkSink: number | undefined = trackers.graphCheckSinkNode(sinkName);

    // Create sink node if it does not exist
    const sinkNode: number = trackers.graphAddSinkNode(sinkName).id;

    // connect appropriate arguments to sink node, according to config
    let isSink = false

    dependencies.forEach(dep => {
        if (DependencyFactory.isDVar(dep) && dep.arg && sink.args.includes(dep.arg)) {
            trackers.graphConnectToSinkNode(dep.source, dep.name, sinkNode);
            isSink = true
        }
    });

    isSink && trackers.graphCreateSinkEdge(stmtId, sinkNode, sinkName)
}

// The package and the function of a name like fs.promises.readFile
function splitName(name: string): [string, string] {
    const dot = name.lastIndexOf(".");
    return [name.slice(0, Math.max(dot, 0)), name.slice(dot + 1)];
}

// Taints what a call returns when the function is a source of type "call"
export function checkIfCallSource(calleeName: string, functionName: string, context: number, callNode: GraphNode, returnLocation: number, stmtId: number, config: Config, trackers: DependencyTracker): void {
    if (!config.callSources.length) return;
    const mapped = (name: string): string | undefined => trackers.getPossibleObjectContexts(name, context)
        .map(n => trackers.checkVariableMap(n)).find(n => n !== undefined);
    const isMember = getASTNode(callNode, "callee").obj.type === "MemberExpression";
    const variable = isMember ? undefined : mapped(functionName);
    const [packageName, name] = variable ? splitName(variable) : [isMember ? mapped(calleeName) ?? calleeName : calleeName, functionName];
    if (config.callSources.some(s => s.source === name && s.packages.some(p => p.package === packageName))) {
        trackers.addTaintedNodeEdge(returnLocation, stmtId, -1);
    }
}

// Whether the property `propName` of the variable `objName` is a source of type "global"
export function isGlobalSource(objName: string, propName: string, context: number, config: Config, trackers: DependencyTracker): boolean {
    const sources = config.globalSources.filter(s => s.source === propName);
    if (!sources.length) return false;
    const variable = trackers.getPossibleObjectContexts(objName, context).map(n => trackers.checkVariableMap(n)).find(n => n !== undefined);
    return sources.some(s => s.object === (variable ?? objName));
}

export function checkIfSource(propertyLocations: number[], config: Config, trackers: DependencyTracker, stmtId: number, prop: GraphNode): void {
    propertyLocations.forEach((propertyLocation: number) => {
        const packageSources = config.packagesSources.filter((s) => s.source === prop.identifier);
        if (packageSources.length > 0) {
            trackers.addTaintedNodeEdge(propertyLocation, stmtId, -1);
        }
    })
}
