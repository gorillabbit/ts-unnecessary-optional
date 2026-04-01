import ts from "typescript";
import path from "path";

export function createProgramFromTsconfig(tsconfigPath: string): {
  program: ts.Program;
  checker: ts.TypeChecker;
  projectDir: string;
} {
  const projectDir = path.dirname(tsconfigPath);
  const configFile = ts.readConfigFile(tsconfigPath, ts.sys.readFile);
  if (configFile.error) {
    const msg = ts.flattenDiagnosticMessageText(
      configFile.error.messageText,
      "\n",
    );
    throw new Error(`Failed to read tsconfig: ${msg}`);
  }
  const parsedConfig = ts.parseJsonConfigFileContent(
    configFile.config,
    ts.sys,
    projectDir,
  );
  const program = ts.createProgram(parsedConfig.fileNames, parsedConfig.options);
  const checker = program.getTypeChecker();
  return { program, checker, projectDir };
}

export function shouldIncludeFile(
  sourceFile: ts.SourceFile,
  sourcePattern: string,
): boolean {
  if (sourceFile.isDeclarationFile) return false;
  return sourceFile.fileName.includes(sourcePattern);
}

export function typeIncludesUndefined(type: ts.Type): boolean {
  if ((type.getFlags() & ts.TypeFlags.Undefined) !== 0) return true;
  if (type.isUnion()) {
    return type.types.some(
      (t) => (t.getFlags() & ts.TypeFlags.Undefined) !== 0,
    );
  }
  return false;
}
