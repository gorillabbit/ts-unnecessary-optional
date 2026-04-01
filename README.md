# ts-unnecessary-optional

Detect unnecessary optional parameters and properties in TypeScript projects by analyzing actual usage across all call/creation sites.

Unlike typical per-file linters, this tool performs **cross-file analysis** using the TypeScript Compiler API to find optionals that could be simplified.

## What it detects

### Function parameters (`args` rule)

| Kind | Description |
|------|-------------|
| **ALWAYS OMITTED** | Optional parameter never provided at any call site — could be removed |
| **ALWAYS DEFINED** | Optional parameter always provided with a non-undefined type — could be made required |
| **ALWAYS SAME VALUE** | Optional parameter always given the same value — could be a constant |

### Interface/type properties (`props` rule)

| Kind | Description |
|------|-------------|
| **ALWAYS DEFINED** | Optional property always provided at every object literal creation site — could be made required |

## Install

```bash
npm install -D ts-unnecessary-optional
```

TypeScript is a peer dependency — you must have it installed in your project.

## Usage

```bash
# Analyze your project (looks for tsconfig.json in current directory)
npx ts-unnecessary-optional

# Specify a tsconfig
npx ts-unnecessary-optional -p tsconfig.build.json

# Run only one rule
npx ts-unnecessary-optional -r args
npx ts-unnecessary-optional -r props

# Use an ignore file
npx ts-unnecessary-optional -i .unnecessary-optional-ignore.json

# JSON output (useful for CI)
npx ts-unnecessary-optional --json

# Custom source file filter (default: /src/)
npx ts-unnecessary-optional -s /lib/
```

## Options

| Flag | Description | Default |
|------|-------------|---------|
| `-p, --project <path>` | Path to tsconfig.json | `tsconfig.json` |
| `-i, --ignore <path>` | Path to ignore list JSON file | — |
| `-s, --source-pattern <pat>` | Substring to filter source files | `/src/` |
| `-r, --rule <rule>` | Run only `args`, `props`, or `both` | `both` |
| `--json` | Output results as JSON | `false` |
| `-h, --help` | Show help | — |

## Ignore file

Create a JSON array of entries to suppress known findings:

```json
[
  {
    "file": "src/api.ts",
    "subject": "fetchData",
    "name": "timeout",
    "reason": "Public API — callers outside this project may use different values"
  }
]
```

The `subject` field is the function name (for args) or type/interface name (for props).
The `name` field is the parameter or property name.

Legacy format with `function`/`parameter` or `type`/`property` keys is also supported.

## Programmatic API

```typescript
import {
  analyzeArgs,
  analyzeProps,
  createProgramFromTsconfig,
} from "ts-unnecessary-optional";

const { program, checker, projectDir } = createProgramFromTsconfig("tsconfig.json");
const argFindings = analyzeArgs(program, checker, projectDir, "/src/");
const propFindings = analyzeProps(program, checker, projectDir, "/src/");
```

## CI integration

Add to your CI pipeline:

```yaml
- run: npx ts-unnecessary-optional -i .unnecessary-optional-ignore.json
```

The process exits with code 1 if any non-ignored findings are detected.

## License

MIT
