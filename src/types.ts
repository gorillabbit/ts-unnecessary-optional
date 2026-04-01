export interface Finding {
  rule: "no-unnecessary-optional-arg" | "no-unnecessary-optional-prop";
  kind: "always-omitted" | "always-same-value" | "always-defined";
  file: string;
  line: number;
  /** Function name (for args) or type/interface name (for props) */
  subject: string;
  /** Parameter or property name */
  name: string;
  /** Number of usage sites analyzed */
  siteCount: number;
  /** Constant value if kind is "always-same-value" */
  value?: string;
  sites: SiteRef[];
}

export interface SiteRef {
  file: string;
  line: number;
}

export interface IgnoreEntry {
  file: string;
  subject: string;
  name: string;
  reason: string;
}

export interface AnalyzeOptions {
  /** Absolute path to tsconfig.json */
  tsconfigPath: string;
  /** Glob pattern to filter source files (default: "/src/") */
  sourcePattern?: string;
  /** Ignore entries to suppress known findings */
  ignoreList?: IgnoreEntry[];
}
