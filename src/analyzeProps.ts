import ts from "typescript";
import path from "path";
import type { Finding, SiteRef } from "./types.js";
import { shouldIncludeFile, typeIncludesUndefined } from "./utils.js";

interface PropInfo {
  name: string;
  isOptional: boolean;
}

interface TypeDefInfo {
  name: string;
  filePath: string;
  line: number;
  props: PropInfo[];
  symbol: ts.Symbol;
}

interface ObjectLiteralSite {
  filePath: string;
  line: number;
  presentProps: Set<string>;
  propsWithUndefined: Set<string>;
  hasSpread: boolean;
}

export function analyzeProps(
  program: ts.Program,
  checker: ts.TypeChecker,
  projectDir: string,
  sourcePattern: string,
): Finding[] {
  const typeDefMap = new Map<ts.Symbol, TypeDefInfo>();

  // Collect interface/type declarations with optional properties
  for (const sourceFile of program.getSourceFiles()) {
    if (!shouldIncludeFile(sourceFile, sourcePattern)) continue;

    ts.forEachChild(sourceFile, function visit(node) {
      if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) {
        const symbol = checker.getSymbolAtLocation(node.name);
        if (!symbol) {
          ts.forEachChild(node, visit);
          return;
        }

        const props = collectOptionalProps(node);
        if (props.some((p) => p.isOptional)) {
          const { line } = sourceFile.getLineAndCharacterOfPosition(
            node.getStart(),
          );
          typeDefMap.set(symbol, {
            name: node.name.getText(),
            filePath: path.relative(projectDir, sourceFile.fileName),
            line: line + 1,
            props,
            symbol,
          });
        }
      }
      ts.forEachChild(node, visit);
    });
  }

  // Find all object literals whose contextual type matches a tracked type
  const literalSites = new Map<ts.Symbol, ObjectLiteralSite[]>();

  for (const sourceFile of program.getSourceFiles()) {
    if (!shouldIncludeFile(sourceFile, sourcePattern)) continue;

    ts.forEachChild(sourceFile, function visit(node) {
      if (ts.isObjectLiteralExpression(node)) {
        const contextualType = checker.getContextualType(node);
        if (contextualType) {
          const matched = matchTypeToTracked(contextualType, typeDefMap, checker);
          if (matched) {
            const { line } = sourceFile.getLineAndCharacterOfPosition(
              node.getStart(),
            );
            const presentProps = new Set<string>();
            const propsWithUndefined = new Set<string>();
            let hasSpread = false;

            for (const prop of node.properties) {
              if (ts.isSpreadAssignment(prop)) {
                hasSpread = true;
              } else if (ts.isPropertyAssignment(prop) && prop.name) {
                const propName = prop.name.getText();
                presentProps.add(propName);
                const valType = checker.getTypeAtLocation(prop.initializer);
                if (typeIncludesUndefined(valType)) {
                  propsWithUndefined.add(propName);
                }
              } else if (
                ts.isShorthandPropertyAssignment(prop) &&
                prop.name
              ) {
                const propName = prop.name.getText();
                presentProps.add(propName);
                const valType = checker.getTypeAtLocation(prop.name);
                if (typeIncludesUndefined(valType)) {
                  propsWithUndefined.add(propName);
                }
              }
            }

            const sites = literalSites.get(matched) ?? [];
            sites.push({
              filePath: path.relative(projectDir, sourceFile.fileName),
              line: line + 1,
              presentProps,
              propsWithUndefined,
              hasSpread,
            });
            literalSites.set(matched, sites);
          }
        }
      }
      ts.forEachChild(node, visit);
    });
  }

  // Analyze
  const findings: Finding[] = [];

  for (const [symbol, typeDef] of typeDefMap) {
    const sites = literalSites.get(symbol);
    if (!sites || sites.length === 0) continue;

    const nonSpreadSites = sites.filter((s) => !s.hasSpread);
    if (nonSpreadSites.length === 0) continue;

    // Skip if any spread sites exist
    const spreadSitesForType = sites.filter((s) => s.hasSpread);
    if (spreadSitesForType.length > 0) continue;

    for (const prop of typeDef.props) {
      if (!prop.isOptional) continue;

      const allPresent = nonSpreadSites.every((site) =>
        site.presentProps.has(prop.name),
      );
      const noneUndefined = nonSpreadSites.every(
        (site) => !site.propsWithUndefined.has(prop.name),
      );

      if (allPresent && noneUndefined) {
        const siteRefs: SiteRef[] = nonSpreadSites.map((s) => ({
          file: s.filePath,
          line: s.line,
        }));

        findings.push({
          rule: "no-unnecessary-optional-prop",
          kind: "always-defined",
          file: typeDef.filePath,
          line: typeDef.line,
          subject: typeDef.name,
          name: prop.name,
          siteCount: nonSpreadSites.length,
          sites: siteRefs,
        });
      }
    }
  }

  return findings;
}

function collectOptionalProps(
  node: ts.InterfaceDeclaration | ts.TypeAliasDeclaration,
): PropInfo[] {
  const props: PropInfo[] = [];

  if (ts.isInterfaceDeclaration(node)) {
    for (const member of node.members) {
      if (ts.isPropertySignature(member) && member.name) {
        props.push({
          name: member.name.getText(),
          isOptional: !!member.questionToken,
        });
      }
    }
  } else if (ts.isTypeAliasDeclaration(node)) {
    const typeNode = node.type;
    if (ts.isTypeLiteralNode(typeNode)) {
      for (const member of typeNode.members) {
        if (ts.isPropertySignature(member) && member.name) {
          props.push({
            name: member.name.getText(),
            isOptional: !!member.questionToken,
          });
        }
      }
    }
  }

  return props;
}

function matchTypeToTracked(
  type: ts.Type,
  typeDefMap: Map<ts.Symbol, TypeDefInfo>,
  checker: ts.TypeChecker,
): ts.Symbol | undefined {
  const symbol = type.getSymbol() ?? type.aliasSymbol;
  if (!symbol) return undefined;

  if (typeDefMap.has(symbol)) return symbol;

  if (symbol.flags & ts.SymbolFlags.Alias) {
    const aliased = checker.getAliasedSymbol(symbol);
    if (typeDefMap.has(aliased)) return aliased;
  }

  return undefined;
}
