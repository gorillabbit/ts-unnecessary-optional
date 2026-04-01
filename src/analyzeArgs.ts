import ts from "typescript";
import path from "path";
import type { Finding, SiteRef } from "./types.js";
import { shouldIncludeFile, typeIncludesUndefined } from "./utils.js";

interface ParamInfo {
  name: string;
  isOptional: boolean;
  hasDefault: boolean;
  index: number;
}

interface FuncInfo {
  name: string;
  filePath: string;
  line: number;
  params: ParamInfo[];
  callSites: CallSiteInfo[];
}

interface CallSiteInfo {
  filePath: string;
  line: number;
  args: (string | undefined)[];
  argIncludesUndefined: boolean[];
}

export function analyzeArgs(
  program: ts.Program,
  checker: ts.TypeChecker,
  projectDir: string,
  sourcePattern: string,
): Finding[] {
  const funcMap = new Map<ts.Symbol, FuncInfo>();

  // Collect function declarations
  for (const sourceFile of program.getSourceFiles()) {
    if (!shouldIncludeFile(sourceFile, sourcePattern)) continue;

    ts.forEachChild(sourceFile, function visit(node) {
      let symbol: ts.Symbol | undefined;
      let params: ts.NodeArray<ts.ParameterDeclaration> | undefined;
      let funcName: string | undefined;

      if (ts.isFunctionDeclaration(node) && node.name) {
        symbol = checker.getSymbolAtLocation(node.name);
        params = node.parameters;
        funcName = node.name.getText();
      } else if (ts.isMethodDeclaration(node) && node.name) {
        symbol = checker.getSymbolAtLocation(node.name);
        params = node.parameters;
        funcName = node.name.getText();
      } else if (
        ts.isVariableDeclaration(node) &&
        node.initializer &&
        (ts.isArrowFunction(node.initializer) ||
          ts.isFunctionExpression(node.initializer))
      ) {
        symbol = checker.getSymbolAtLocation(node.name);
        params = node.initializer.parameters;
        funcName = node.name.getText();
      }

      if (symbol && params && funcName) {
        const paramInfos: ParamInfo[] = params.map((p, i) => ({
          name: p.name.getText(),
          isOptional: !!p.questionToken,
          hasDefault: !!p.initializer,
          index: i,
        }));

        if (paramInfos.some((p) => p.isOptional || p.hasDefault)) {
          const { line } = sourceFile.getLineAndCharacterOfPosition(
            node.getStart(),
          );
          funcMap.set(symbol, {
            name: funcName,
            filePath: path.relative(projectDir, sourceFile.fileName),
            line: line + 1,
            params: paramInfos,
            callSites: [],
          });
        }
      }

      ts.forEachChild(node, visit);
    });
  }

  // Collect call sites
  for (const sourceFile of program.getSourceFiles()) {
    if (!shouldIncludeFile(sourceFile, sourcePattern)) continue;

    ts.forEachChild(sourceFile, function visit(node) {
      if (ts.isCallExpression(node)) {
        let calledSymbol: ts.Symbol | undefined;
        const expr = node.expression;

        if (ts.isIdentifier(expr)) {
          calledSymbol = checker.getSymbolAtLocation(expr);
        } else if (ts.isPropertyAccessExpression(expr)) {
          calledSymbol = checker.getSymbolAtLocation(expr.name);
        }

        if (calledSymbol) {
          if (calledSymbol.flags & ts.SymbolFlags.Alias) {
            calledSymbol = checker.getAliasedSymbol(calledSymbol);
          }

          const funcInfo = funcMap.get(calledSymbol);
          if (funcInfo) {
            const { line } = sourceFile.getLineAndCharacterOfPosition(
              node.getStart(),
            );
            const args: (string | undefined)[] = [];
            const argIncludesUndefined: boolean[] = [];
            for (let i = 0; i < funcInfo.params.length; i++) {
              if (i < node.arguments.length) {
                args.push(node.arguments[i].getText());
                const argType = checker.getTypeAtLocation(node.arguments[i]);
                argIncludesUndefined.push(typeIncludesUndefined(argType));
              } else {
                args.push(undefined);
                argIncludesUndefined.push(true);
              }
            }
            funcInfo.callSites.push({
              filePath: path.relative(projectDir, sourceFile.fileName),
              line: line + 1,
              args,
              argIncludesUndefined,
            });
          }
        }
      }

      ts.forEachChild(node, visit);
    });
  }

  // Analyze
  const findings: Finding[] = [];

  for (const [, funcInfo] of funcMap) {
    if (funcInfo.callSites.length === 0) continue;

    for (const param of funcInfo.params) {
      if (!param.isOptional && !param.hasDefault) continue;

      const argValues = funcInfo.callSites.map((cs) => cs.args[param.index]);
      const allOmitted = argValues.every((v) => v === undefined);
      const nonUndefined = argValues.filter((v) => v !== undefined);
      const allSameValue =
        nonUndefined.length > 0 &&
        nonUndefined.every((v) => v === nonUndefined[0]);
      const allProvidedSame =
        allSameValue && nonUndefined.length === argValues.length;

      const allDefinedType =
        !allOmitted &&
        argValues.every((v) => v !== undefined) &&
        funcInfo.callSites.every(
          (cs) => !cs.argIncludesUndefined[param.index],
        );

      const sites: SiteRef[] = funcInfo.callSites.map((cs) => ({
        file: cs.filePath,
        line: cs.line,
      }));

      if (allOmitted) {
        findings.push({
          rule: "no-unnecessary-optional-arg",
          kind: "always-omitted",
          file: funcInfo.filePath,
          line: funcInfo.line,
          subject: funcInfo.name,
          name: param.name,
          siteCount: funcInfo.callSites.length,
          sites,
        });
      } else if (allDefinedType) {
        findings.push({
          rule: "no-unnecessary-optional-arg",
          kind: "always-defined",
          file: funcInfo.filePath,
          line: funcInfo.line,
          subject: funcInfo.name,
          name: param.name,
          siteCount: funcInfo.callSites.length,
          sites,
        });
      } else if (allProvidedSame) {
        findings.push({
          rule: "no-unnecessary-optional-arg",
          kind: "always-same-value",
          file: funcInfo.filePath,
          line: funcInfo.line,
          subject: funcInfo.name,
          name: param.name,
          siteCount: funcInfo.callSites.length,
          value: nonUndefined[0],
          sites,
        });
      }
    }
  }

  return findings;
}
