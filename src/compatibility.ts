import ts from 'typescript';

/** Document modes Internet Explorer / the MSHTML host can select. */
export type IEDocumentMode = 5 | 7 | 8 | 9 | 10 | 11;
export const VALID_IE_MODES: readonly IEDocumentMode[] = [5, 7, 8, 9, 10, 11];

export const COMPATIBILITY_SOURCE = 'HTA Compatibility';
/** TS diagnostic code used for custom compatibility checks. */
export const COMPATIBILITY_TS_CODE = 90001;

export interface CompatibilityIssue {
  code: string;
  severity: 'error' | 'warning' | 'information';
  message: string;
  start?: number;
  length?: number;
}

/** A TS diagnostic that also carries its HTA diagnostic code. */
export type CompatDiagnostic = ts.Diagnostic & { htaCode: string };

export const modeLabel = (mode: IEDocumentMode) => `IE${mode}`;
export const compatCode = (d: ts.Diagnostic): string | undefined =>
  'htaCode' in d ? (d as CompatDiagnostic).htaCode : undefined;
const isBindingPattern = (n: ts.Node): n is ts.BindingPattern =>
  ts.isObjectBindingPattern(n) || ts.isArrayBindingPattern(n);

/** Rules selected by the HTML document mode. */
export function getHTACompatibility(mode: IEDocumentMode) {
  return {
    allowLetConst: mode >= 11,
    allowHTAApplication: mode <= 9
  };
}

/** Warn when <HTA:APPLICATION> is present in a mode where IE ignores it. */
export function validateHTAElement(tagName: string, mode: IEDocumentMode): string | undefined {
  if (tagName.toLowerCase() !== 'hta:application') { return; }
  if (mode >= 10) { return '<HTA:APPLICATION> has no effect in IE10 or newer document modes.'; }
}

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

/** ES2015+ syntax that the HTA script host cannot parse. */
export function validateHTASyntax(
  source: ts.SourceFile,
  mode: IEDocumentMode
): ts.Diagnostic[] {
  const diagnostics: CompatDiagnostic[] = [];
  const profile = getHTACompatibility(mode);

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
      if (!profile.allowLetConst &&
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

/** Runtime APIs whose names are found in the script, with the first IE mode that shipped them. */
interface ApiRule {
  code: string;
  feature: string;
  /** Document mode that introduced the API, or 'never' for APIs IE never shipped. */
  minMode: IEDocumentMode | 'never';
  /** Dotted names match `A.B` exactly; plain names match global identifiers or any property access. */
  kind: 'global' | 'static' | 'member';
}

const apiRules: ApiRule[] = [
  // Runtime objects/methods IE never shipped, even in IE11 mode.
  { code: 'HTA016', feature: 'Map', minMode: 'never', kind: 'global' },
  { code: 'HTA017', feature: 'Set', minMode: 'never', kind: 'global' },
  { code: 'HTA018', feature: 'WeakMap', minMode: 'never', kind: 'global' },
  { code: 'HTA019', feature: 'WeakSet', minMode: 'never', kind: 'global' },
  { code: 'HTA020', feature: 'Promise', minMode: 'never', kind: 'global' },
  { code: 'HTA021', feature: 'Symbol', minMode: 'never', kind: 'global' },
  { code: 'HTA022', feature: 'Proxy', minMode: 'never', kind: 'global' },
  { code: 'HTA023', feature: 'Reflect', minMode: 'never', kind: 'global' },
  { code: 'HTA024', feature: 'fetch', minMode: 'never', kind: 'global' },
  { code: 'HTA025', feature: 'Array.from', minMode: 'never', kind: 'static' },
  { code: 'HTA026', feature: 'Array.of', minMode: 'never', kind: 'static' },
  { code: 'HTA027', feature: 'Object.assign', minMode: 'never', kind: 'static' },
  { code: 'HTA028', feature: 'Object.is', minMode: 'never', kind: 'static' },
  { code: 'HTA029', feature: 'Object.setPrototypeOf', minMode: 'never', kind: 'static' },
  { code: 'HTA030', feature: 'Number.isNaN', minMode: 'never', kind: 'static' },
  { code: 'HTA031', feature: 'Number.isFinite', minMode: 'never', kind: 'static' },
  { code: 'HTA032', feature: 'Number.isInteger', minMode: 'never', kind: 'static' },
  { code: 'HTA033', feature: 'String.fromCodePoint', minMode: 'never', kind: 'static' },
  { code: 'HTA034', feature: 'startsWith', minMode: 'never', kind: 'member' },
  { code: 'HTA035', feature: 'endsWith', minMode: 'never', kind: 'member' },
  { code: 'HTA036', feature: 'includes', minMode: 'never', kind: 'member' },
  { code: 'HTA037', feature: 'repeat', minMode: 'never', kind: 'member' },
  { code: 'HTA038', feature: 'codePointAt', minMode: 'never', kind: 'member' },
  { code: 'HTA039', feature: 'find', minMode: 'never', kind: 'member' },
  { code: 'HTA040', feature: 'findIndex', minMode: 'never', kind: 'member' },
  { code: 'HTA041', feature: 'fill', minMode: 'never', kind: 'member' },
  { code: 'HTA042', feature: 'copyWithin', minMode: 'never', kind: 'member' },
  // ES5 syntax whose runtime API requires a newer document mode.
  { code: 'HTA043', feature: 'addEventListener', minMode: 9, kind: 'member' },
  { code: 'HTA044', feature: 'removeEventListener', minMode: 9, kind: 'member' },
  { code: 'HTA045', feature: 'dispatchEvent', minMode: 9, kind: 'member' },
  { code: 'HTA046', feature: 'querySelector', minMode: 9, kind: 'member' },
  { code: 'HTA047', feature: 'querySelectorAll', minMode: 9, kind: 'member' },
  { code: 'HTA048', feature: 'classList', minMode: 10, kind: 'member' },
  { code: 'HTA049', feature: 'dataset', minMode: 11, kind: 'member' },
  { code: 'HTA050', feature: 'Object.keys', minMode: 9, kind: 'static' },
  { code: 'HTA051', feature: 'Object.create', minMode: 9, kind: 'static' },
  { code: 'HTA052', feature: 'Array.isArray', minMode: 9, kind: 'static' },
  { code: 'HTA053', feature: 'JSON', minMode: 9, kind: 'global' },
  { code: 'HTA054', feature: 'getComputedStyle', minMode: 9, kind: 'global' }
];

/** ES5 syntax whose runtime API is not supported by the document mode. */
export function validateHTARuntime(
  source: ts.SourceFile,
  mode: IEDocumentMode
): ts.Diagnostic[] {
  const diagnostics: CompatDiagnostic[] = [];
  const active = apiRules.filter(r => r.minMode === 'never' || r.minMode > mode);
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

/** All JavaScript compatibility diagnostics for an HTA script source. */
export function validateHTA(source: ts.SourceFile, mode: IEDocumentMode): ts.Diagnostic[] {
  return [...validateHTASyntax(source, mode), ...validateHTARuntime(source, mode)];
}

/** Convert TS compatibility diagnostics into editor-neutral issues. */
export function issuesOf(diagnostics: ts.Diagnostic[]): CompatibilityIssue[] {
  return diagnostics.map(d => ({
    code: compatCode(d) ?? 'HTA000',
    severity: d.category === ts.DiagnosticCategory.Warning ? 'warning'
      : d.category === ts.DiagnosticCategory.Message ? 'information' : 'error',
    message: ts.flattenDiagnosticMessageText(d.messageText, '\n'),
    start: d.start ?? 0,
    length: d.length ?? 0
  }));
}
