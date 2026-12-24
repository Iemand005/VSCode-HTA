import ts from 'typescript';

export type HTAMode = 'legacy' | 'ie11';

export const COMPATIBILITY_SOURCE = 'HTA Compatibility';
/** TS diagnostic code used for custom compatibility checks. */
export const COMPATIBILITY_TS_CODE = 90001;

const rules: Record<HTAMode, { letConst: boolean }> = {
  legacy: { letConst: false },
  ie11: { letConst: true }
};

/** VS Code diagnostic codes, in the order features appear below. */
const syntaxCodes = [
  'Arrow functions', 'Classes', 'Template literals', 'Spread syntax', 'for...of',
  'async/await', 'Generators', 'let/const declarations', 'Destructuring',
  'Parameter destructuring', 'Rest parameters', 'Default parameters',
  'Computed property names', 'Object property shorthand', 'Object method shorthand'
];
const codeOf = new Map(syntaxCodes.map((feature, i) => [feature, `HTA${String(i + 1).padStart(3, '0')}`]));
const plural = new Set(['Arrow functions', 'Classes', 'Template literals', 'Generators',
  'let/const declarations', 'Rest parameters', 'Default parameters', 'Computed property names']);

/** A TS diagnostic that also carries its HTA diagnostic code. */
export type CompatDiagnostic = ts.Diagnostic & { htaCode: string };

export const modeLabel = (mode: HTAMode) => mode === 'ie11' ? 'IE11' : 'legacy';
export const compatCode = (d: ts.Diagnostic): string | undefined =>
  'htaCode' in d ? (d as CompatDiagnostic).htaCode : undefined;
const isBindingPattern = (n: ts.Node): n is ts.BindingPattern =>
  ts.isObjectBindingPattern(n) || ts.isArrayBindingPattern(n);

/** ES2015+ syntax that the HTA script host cannot parse. */
export function validateHTASyntax(
  source: ts.SourceFile,
  mode: HTAMode
): ts.Diagnostic[] {
  const diagnostics: CompatDiagnostic[] = [];
  const profile = rules[mode];

  function report(node: ts.Node, feature: string) {
    diagnostics.push({
      file: source,
      start: node.getStart(source),
      length: node.getWidth(source),
      category: ts.DiagnosticCategory.Error,
      code: COMPATIBILITY_TS_CODE,
      htaCode: codeOf.get(feature) ?? 'HTA000',
      messageText: `${feature} ${plural.has(feature) ? 'are' : 'is'} not supported in ${modeLabel(mode)} HTA mode.`
    });
  }

  function visit(node: ts.Node) {
    if (ts.isArrowFunction(node)) { report(node, 'Arrow functions'); }

    if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) { report(node, 'Classes'); }

    if (ts.isTemplateExpression(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      report(node, 'Template literals');
    }

    if (ts.isSpreadElement(node) || ts.isSpreadAssignment(node)) { report(node, 'Spread syntax'); }

    if (ts.isForOfStatement(node)) { report(node, 'for...of'); }

    if (ts.isAwaitExpression(node)) { report(node, 'async/await'); }

    if (ts.isYieldExpression(node)) { report(node, 'Generators'); }

    if (ts.isVariableDeclarationList(node)) {
      if (!profile.letConst &&
          (node.flags & (ts.NodeFlags.Let | ts.NodeFlags.Const))) {
        report(node, 'let/const declarations');
      }
    }

    if (ts.isVariableDeclaration(node) && isBindingPattern(node.name)) {
      report(node.name, 'Destructuring');
    }

    if (ts.isParameter(node)) {
      if (isBindingPattern(node.name)) { report(node.name, 'Parameter destructuring'); }
      if (node.dotDotDotToken) { report(node, 'Rest parameters'); }
      if (node.initializer) { report(node.initializer, 'Default parameters'); }
    }

    if (ts.isPropertyAssignment(node) && node.name && ts.isComputedPropertyName(node.name)) {
      report(node.name, 'Computed property names');
    }

    if (ts.isShorthandPropertyAssignment(node)) { report(node, 'Object property shorthand'); }

    if (ts.isMethodDeclaration(node) && node.parent && ts.isObjectLiteralExpression(node.parent)) {
      report(node, 'Object method shorthand');
    }

    ts.forEachChild(node, visit);
  }

  visit(source);
  return diagnostics;
}

/** Runtime APIs whose names are found in the script, with the host that introduced them. */
interface ApiRule {
  code: string;
  feature: string;
  /** 'ie11' means available from IE11 on (so legacy/IE8 lacks it); 'both' means IE11 lacks it too. */
  missingIn: 'legacy' | 'both';
  /** Dotted names match `A.B` exactly; plain names match global identifiers or any property access. */
  kind: 'global' | 'static' | 'member';
}

const apiRules: ApiRule[] = [
  // ES5 syntax, but runtime objects/methods IE11 never shipped.
  { code: 'HTA016', feature: 'Map', missingIn: 'both', kind: 'global' },
  { code: 'HTA017', feature: 'Set', missingIn: 'both', kind: 'global' },
  { code: 'HTA018', feature: 'WeakMap', missingIn: 'both', kind: 'global' },
  { code: 'HTA019', feature: 'WeakSet', missingIn: 'both', kind: 'global' },
  { code: 'HTA020', feature: 'Promise', missingIn: 'both', kind: 'global' },
  { code: 'HTA021', feature: 'Symbol', missingIn: 'both', kind: 'global' },
  { code: 'HTA022', feature: 'Proxy', missingIn: 'both', kind: 'global' },
  { code: 'HTA023', feature: 'Reflect', missingIn: 'both', kind: 'global' },
  { code: 'HTA024', feature: 'fetch', missingIn: 'both', kind: 'global' },
  { code: 'HTA025', feature: 'Array.from', missingIn: 'both', kind: 'static' },
  { code: 'HTA026', feature: 'Array.of', missingIn: 'both', kind: 'static' },
  { code: 'HTA027', feature: 'Object.assign', missingIn: 'both', kind: 'static' },
  { code: 'HTA028', feature: 'Object.is', missingIn: 'both', kind: 'static' },
  { code: 'HTA029', feature: 'Object.setPrototypeOf', missingIn: 'both', kind: 'static' },
  { code: 'HTA030', feature: 'Number.isNaN', missingIn: 'both', kind: 'static' },
  { code: 'HTA031', feature: 'Number.isFinite', missingIn: 'both', kind: 'static' },
  { code: 'HTA032', feature: 'Number.isInteger', missingIn: 'both', kind: 'static' },
  { code: 'HTA033', feature: 'String.fromCodePoint', missingIn: 'both', kind: 'static' },
  { code: 'HTA034', feature: 'startsWith', missingIn: 'both', kind: 'member' },
  { code: 'HTA035', feature: 'endsWith', missingIn: 'both', kind: 'member' },
  { code: 'HTA036', feature: 'includes', missingIn: 'both', kind: 'member' },
  { code: 'HTA037', feature: 'repeat', missingIn: 'both', kind: 'member' },
  { code: 'HTA038', feature: 'codePointAt', missingIn: 'both', kind: 'member' },
  { code: 'HTA039', feature: 'find', missingIn: 'both', kind: 'member' },
  { code: 'HTA040', feature: 'findIndex', missingIn: 'both', kind: 'member' },
  { code: 'HTA041', feature: 'fill', missingIn: 'both', kind: 'member' },
  { code: 'HTA042', feature: 'copyWithin', missingIn: 'both', kind: 'member' },
  // ES5 syntax, but only available from IE9+ (legacy mode targets IE8).
  { code: 'HTA043', feature: 'addEventListener', missingIn: 'legacy', kind: 'member' },
  { code: 'HTA044', feature: 'removeEventListener', missingIn: 'legacy', kind: 'member' },
  { code: 'HTA045', feature: 'dispatchEvent', missingIn: 'legacy', kind: 'member' },
  { code: 'HTA046', feature: 'querySelector', missingIn: 'legacy', kind: 'member' },
  { code: 'HTA047', feature: 'querySelectorAll', missingIn: 'legacy', kind: 'member' },
  { code: 'HTA048', feature: 'classList', missingIn: 'legacy', kind: 'member' },
  { code: 'HTA049', feature: 'dataset', missingIn: 'legacy', kind: 'member' },
  { code: 'HTA050', feature: 'Object.keys', missingIn: 'legacy', kind: 'static' },
  { code: 'HTA051', feature: 'Object.create', missingIn: 'legacy', kind: 'static' },
  { code: 'HTA052', feature: 'Array.isArray', missingIn: 'legacy', kind: 'static' },
  { code: 'HTA053', feature: 'JSON', missingIn: 'legacy', kind: 'global' },
  { code: 'HTA054', feature: 'getComputedStyle', missingIn: 'legacy', kind: 'global' }
];

/** ES5 syntax whose runtime API is not supported by the target HTA host. */
export function validateHTARuntime(
  source: ts.SourceFile,
  mode: HTAMode
): ts.Diagnostic[] {
  const diagnostics: CompatDiagnostic[] = [];
  const active = apiRules.filter(r => r.missingIn === 'both' || (r.missingIn === 'legacy' && mode === 'legacy'));
  const globals = new Map(active.filter(r => r.kind === 'global').map(r => [r.feature, r]));
  const statics = new Map(active.filter(r => r.kind === 'static').map(r => [r.feature, r]));
  const members = new Map(active.filter(r => r.kind === 'member').map(r => [r.feature, r]));

  // Don't flag a global name that the HTA itself declares.
  const declared = new Set<string>();
  const collect = (n: ts.Node) => {
    if ((ts.isVariableDeclaration(n) || ts.isParameter(n) || ts.isFunctionDeclaration(n)) &&
        n.name && ts.isIdentifier(n.name)) {
      declared.add(n.name.text);
    }
    ts.forEachChild(n, collect);
  };
  collect(source);

  function report(node: ts.Node, rule: ApiRule) {
    diagnostics.push({
      file: source,
      start: node.getStart(source),
      length: node.getWidth(source),
      category: ts.DiagnosticCategory.Error,
      code: COMPATIBILITY_TS_CODE,
      htaCode: rule.code,
      messageText: `${rule.feature} is not supported in ${modeLabel(mode)} HTA mode.`
    });
  }

  function visit(node: ts.Node) {
    if (ts.isPropertyAccessExpression(node)) {
      const staticName = `${node.expression.getText(source)}.${node.name.text}`;
      const staticRule = statics.get(staticName);
      if (staticRule) { report(node, staticRule); }
      else {
        const memberRule = members.get(node.name.text);
        if (memberRule) { report(node.name, memberRule); }
      }
    } else if (ts.isIdentifier(node)) {
      const p = node.parent;
      // Skip property names, declaration names, imports and labels.
      const isName = (p && 'name' in p && p.name === node) ||
        ts.isPropertyAccessExpression(p) || ts.isQualifiedName(p) ||
        ts.isImportSpecifier(p) || ts.isLabeledStatement(p) || ts.isBreakOrContinueStatement(p);
      const globalRule = !isName && globals.get(node.text);
      if (globalRule && !declared.has(node.text)) { report(node, globalRule); }
    }
    ts.forEachChild(node, visit);
  }

  visit(source);
  return diagnostics;
}

/** All compatibility diagnostics for an HTA script source. */
export function validateHTA(source: ts.SourceFile, mode: HTAMode): ts.Diagnostic[] {
  return [...validateHTASyntax(source, mode), ...validateHTARuntime(source, mode)];
}
