import fs = require("fs");
import { readSummaries, type Summaries } from "./summary_reader";
import path = require('path');

export interface Package {
    package: string
    args: number[]
}

export interface FunctionSink {
    sink: string
    args: number[]
}

export interface NewSink {
    sink: string
    args: number[]
}

export interface PackageSink {
    sink: string
    packages: Package[]
}

export interface PackageSource {
    source: string
    packages: Package[]
}

export interface GlobalSource {
    source: string
    object: string
}

export type Sink = FunctionSink | NewSink | PackageSink;
export type Source = PackageSource;
export interface Config {
    functions: FunctionSink[]
    news: NewSink[]
    packagesSinks: PackageSink[]
    packagesSources: PackageSource[]
    globalSources: GlobalSource[]
    callSources: PackageSource[]
    summaries: Summaries
    plus?: boolean
}

export function readConfig(filePath: string): Config {
    const functionSinks: FunctionSink[] = [];
    const newSinks: NewSink[] = [];
    const packageSinks: PackageSink[] = [];
    const packageSources: PackageSource[] = [];
    const globalSources: GlobalSource[] = [];
    const callSources: PackageSource[] = [];

    const config = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (config.sinks) {
        const vulnerabilityTypes = config.sinks;
        Object.keys(vulnerabilityTypes).forEach(vuln => {
            vulnerabilityTypes[vuln].forEach((sink: any) => {
                const sinkName: string = sink.sink;
                const sinkType: string = sink.type;

                switch (sinkType) {
                    case "new": {
                        newSinks.push({
                            sink: sinkName,
                            args: sink.args
                        });
                        break;
                    }
                    case "function": {
                        functionSinks.push({
                            sink: sinkName,
                            args: sink.args
                        });
                        break;
                    }
                    case "package": {
                        packageSinks.push({
                            sink: sinkName,
                            packages: sink.packages
                        });
                        break;
                    }
                }
            });
        });
    }

    if (config.sources) {
        const sources = config.sources;
        sources.forEach((source: any) => {
            const sourceName: string = source.source;
            const sourceType: string = source.type;

            switch (sourceType) {
                case "package": {
                    packageSources.push({
                        source: sourceName,
                        packages: source.packages
                    });
                    break;
                }
                // The property `source` of the global variable or module `object`, e.g. process.argv
                case "global": {
                    globalSources.push({ source: sourceName, object: source.object });
                    break;
                }
                // What a call of the package function `source` returns, e.g. fs.readFileSync
                case "call": {
                    callSources.push({ source: sourceName, packages: source.packages });
                    break;
                }
            }
        });
    }

    const summaries = readSummaries(path.join(path.dirname(__dirname), "summaries.json"));

    return {
        functions: functionSinks,
        news: newSinks,
        packagesSinks: packageSinks,
        packagesSources: packageSources,
        globalSources,
        callSources,
        summaries
    };
}
