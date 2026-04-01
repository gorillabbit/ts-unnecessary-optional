#!/usr/bin/env node
import path from "path";
import { readFileSync, existsSync } from "fs";
import { parseArgs } from "node:util";
import { analyzeArgs } from "./analyzeArgs.js";
import { analyzeProps } from "./analyzeProps.js";
import { createProgramFromTsconfig } from "./utils.js";
import type { Finding, IgnoreEntry } from "./types.js";

const { values } = parseArgs({
  options: {
    project: { type: "string", short: "p", default: "tsconfig.json" },
    ignore: { type: "string", short: "i" },
    "source-pattern": { type: "string", short: "s", default: "/src/" },
    rule: { type: "string", short: "r" },
    json: { type: "boolean", default: false },
    help: { type: "boolean", short: "h", default: false },
  },
  strict: true,
});

if (values.help) {
  console.log(`
ts-unnecessary-optional - Detect unnecessary optional parameters and properties

Usage:
  ts-unnecessary-optional [options]

Options:
  -p, --project <path>         Path to tsconfig.json (default: tsconfig.json)
  -i, --ignore <path>          Path to ignore list JSON file
  -s, --source-pattern <pat>   Substring to filter source files (default: /src/)
  -r, --rule <rule>            Run only a specific rule: args, props, or both (default: both)
      --json                   Output results as JSON
  -h, --help                   Show this help

Ignore file format (JSON array):
  [{ "file": "src/foo.ts", "subject": "myFunc", "name": "param", "reason": "..." }]

Rules:
  args   Detect optional/default function parameters that are never varied
  props  Detect optional interface/type properties always provided at creation sites
`);
  process.exit(0);
}

const tsconfigPath = path.resolve(values.project!);
if (!existsSync(tsconfigPath)) {
  console.error(`Error: tsconfig not found at ${tsconfigPath}`);
  process.exit(1);
}

const sourcePattern = values["source-pattern"]!;
const ruleFilter = values.rule ?? "both";
if (!["args", "props", "both"].includes(ruleFilter)) {
  console.error(`Error: --rule must be "args", "props", or "both"`);
  process.exit(1);
}

// Load ignore list (supports both native format and legacy format with function/parameter or type/property keys)
let ignoreList: IgnoreEntry[] = [];
if (values.ignore) {
  const ignorePath = path.resolve(values.ignore);
  if (existsSync(ignorePath)) {
    const raw = readFileSync(ignorePath, "utf8");
    const parsed = JSON.parse(raw) as Record<string, string>[];
    ignoreList = parsed.map((e) => ({
      file: e.file,
      subject: e.subject ?? e.function ?? e.type ?? "",
      name: e.name ?? e.parameter ?? e.property ?? "",
      reason: e.reason ?? "",
    }));
  }
}

function isIgnored(f: Finding): boolean {
  return ignoreList.some(
    (e) => e.file === f.file && e.subject === f.subject && e.name === f.name,
  );
}

// Run analysis
const { program, checker, projectDir } = createProgramFromTsconfig(tsconfigPath);

const allFindings: Finding[] = [];

if (ruleFilter === "args" || ruleFilter === "both") {
  allFindings.push(...analyzeArgs(program, checker, projectDir, sourcePattern));
}
if (ruleFilter === "props" || ruleFilter === "both") {
  allFindings.push(
    ...analyzeProps(program, checker, projectDir, sourcePattern),
  );
}

const newFindings = allFindings.filter((f) => !isIgnored(f));
const ignoredFindings = allFindings.filter((f) => isIgnored(f));

// Output
if (values.json) {
  console.log(JSON.stringify({ findings: newFindings, ignored: ignoredFindings }, null, 2));
  process.exit(newFindings.length > 0 ? 1 : 0);
}

if (ignoredFindings.length > 0) {
  console.log(`Ignored findings (${ignoredFindings.length}):`);
  for (const f of ignoredFindings) {
    const label = f.rule === "no-unnecessary-optional-arg" ? `${f.subject}()` : f.subject;
    console.log(`  ${f.file}:${f.line} ${label} — "${f.name}" [${f.kind}]`);
  }
  console.log();
}

if (newFindings.length > 0) {
  console.error(
    `ERROR: ${newFindings.length} unnecessary optional(s) found:\n`,
  );
  for (const f of newFindings) {
    const kindLabel =
      f.kind === "always-omitted"
        ? "ALWAYS OMITTED"
        : f.kind === "always-defined"
          ? "ALWAYS DEFINED"
          : "ALWAYS SAME VALUE";

    const subjectLabel =
      f.rule === "no-unnecessary-optional-arg" ? `${f.subject}()` : f.subject;

    console.error(`[${kindLabel}] ${f.file}:${f.line} — ${subjectLabel}`);

    let detail: string;
    if (f.kind === "always-omitted") {
      detail = "is never provided";
    } else if (f.kind === "always-defined") {
      detail =
        "is always provided with a non-undefined type — consider making it required";
    } else {
      detail = `is always: ${f.value}`;
    }
    console.error(
      `  "${f.name}" ${detail} (${f.siteCount} site(s))`,
    );
    for (const s of f.sites) {
      console.error(`    ${s.file}:${s.line}`);
    }
    console.error();
  }
  process.exit(1);
} else {
  console.log(
    `OK: ${allFindings.length} finding(s), all ignored. No new issues.`,
  );
}
