import * as vscode from 'vscode';
import ts from 'typescript';
import path from 'path';
import { registerWeb } from './web';
import { registerTs, jsDoc } from './tsProviders';
import { validateHTA, issuesOf, COMPATIBILITY_SOURCE, CompatibilityIssue, IEDocumentMode } from './compatibility';
import { analyzeDocument } from './documentMode';

const collection = vscode.languages.createDiagnosticCollection('hta');
const SCRIPT_RE = /(<script\b[^>]*>)([\s\S]*?)(<\/script\s*>)/gi;
const timers = new Map<string, NodeJS.Timeout>();
const registry = ts.createDocumentRegistry(); // shares parsed lib files between services
let typesFile = '';

const blank = (s: string) => s.replace(/[^\r\n]/g, ' ');
const norm = (p: string) => p.replace(/\\/g, '/');
const isHta = (d: vscode.TextDocument) => d.fileName.toLowerCase().endsWith('.hta');

/** Keep only JS script bodies; blank everything else so offsets stay identical. */
function extractScripts(text: string) {
  let out = '', last = 0, m: RegExpExecArray | null;
  SCRIPT_RE.lastIndex = 0;
  while ((m = SCRIPT_RE.exec(text))) {
    const open = m[1], body = m[2];
    const skip = /\b(src|for)\s*=/i.test(open) || /(language|type)\s*=\s*["']?(text\/)?vbs/i.test(open);
    const bodyStart = m.index + open.length;
    out += blank(text.slice(last, bodyStart)) + (skip ? blank(body) : body);
    last = bodyStart + body.length;
  }
  return out + blank(text.slice(last));
}

interface Entry { service: ts.LanguageService; file: string; text: string; version: number; }
// One service per HTA, so globals in one app don't collide with another.
const entries = new Map<string, Entry>();

function createEntry(doc: vscode.TextDocument): Entry {
  const file = norm(doc.fileName) + '.js';
  let options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES5,
    lib: ['lib.es5.d.ts', 'lib.dom.d.ts'],
    types: []
  };
  let extra: string[] = [];
  const cfgPath = ts.findConfigFile(norm(path.dirname(doc.fileName)), ts.sys.fileExists, 'jsconfig.json');
  if (cfgPath) {
    const cfg = ts.getParsedCommandLineOfConfigFile(
      cfgPath, {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} });
    if (cfg) {
      options = cfg.options;
      extra = cfg.fileNames.filter(f => norm(f) !== file);
    }
  }
  options = { ...options, allowJs: true, checkJs: true, noEmit: true };

  const entry = { file, text: '', version: -1 } as Entry;
  const host: ts.LanguageServiceHost = {
    getCompilationSettings: () => options,
    getScriptFileNames: () => [typesFile, file, ...extra],
    getScriptVersion: f => norm(f) === file ? String(entry.version)
      : String(ts.sys.getModifiedTime?.(f)?.getTime() ?? 0),
    getScriptSnapshot: f => {
      const text = norm(f) === file ? entry.text : ts.sys.readFile(f);
      return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
    },
    getCurrentDirectory: () => path.dirname(doc.fileName),
    getDefaultLibFileName: o => ts.getDefaultLibFilePath(o),
    fileExists: f => norm(f) === file || ts.sys.fileExists(f),
    readFile: f => norm(f) === file ? entry.text : ts.sys.readFile(f),
    directoryExists: ts.sys.directoryExists,
    getDirectories: ts.sys.getDirectories
  };
  entry.service = ts.createLanguageService(host, registry);
  return entry;
}

function sync(doc: vscode.TextDocument): Entry {
  const key = doc.uri.toString();
  let entry = entries.get(key);
  if (!entry) {
    entries.set(key, entry = createEntry(doc));
  }
  if (entry.version !== doc.version) {
    entry.text = extractScripts(doc.getText());
    entry.version = doc.version;
  }
  return entry;
}

function toDiagnostic(d: ts.Diagnostic, doc: vscode.TextDocument) {
  const start = d.start ?? 0;
  const diag = new vscode.Diagnostic(
    new vscode.Range(doc.positionAt(start), doc.positionAt(start + (d.length ?? 0))),
    ts.flattenDiagnosticMessageText(d.messageText, '\n'),
    d.category === ts.DiagnosticCategory.Error ? vscode.DiagnosticSeverity.Error
      : d.category === ts.DiagnosticCategory.Warning ? vscode.DiagnosticSeverity.Warning
      : vscode.DiagnosticSeverity.Information);
  diag.source = 'hta';
  diag.code = d.code;
  return diag;
}

function toIssueDiagnostic(issue: CompatibilityIssue, doc: vscode.TextDocument) {
  const start = issue.start ?? 0;
  const diag = new vscode.Diagnostic(
    new vscode.Range(doc.positionAt(start), doc.positionAt(start + (issue.length ?? 0))),
    issue.message,
    issue.severity === 'error' ? vscode.DiagnosticSeverity.Error
      : issue.severity === 'warning' ? vscode.DiagnosticSeverity.Warning
      : vscode.DiagnosticSeverity.Information);
  diag.source = COMPATIBILITY_SOURCE;
  diag.code = issue.code;
  return diag;
}

function check(doc: vscode.TextDocument) {
  if (!isHta(doc)) {
    return;
  }
  const cfg = vscode.workspace.getConfiguration('hta');
  if (!cfg.get('diagnostics.enable', true)) {
    collection.delete(doc.uri);
    return;
  }
  // The HTML document mode is the single source of truth for both HTML and JS rules.
  const analysis = analyzeDocument(doc.getText(), {
    maxIE: cfg.get<IEDocumentMode>('compatibility.maxIE', 11),
    fallbackMode: cfg.get<IEDocumentMode>('compatibility.fallbackMode', 7)
  });
  const { service, file } = sync(doc);
  const diags = [...service.getSyntacticDiagnostics(file), ...service.getSemanticDiagnostics(file)]
    .filter(d => d.start !== undefined)
    .map(d => toDiagnostic(d, doc));
  const source = service.getProgram()?.getSourceFile(file);
  const issues = [...analysis.issues, ...(source ? issuesOf(validateHTA(source, analysis.mode)) : [])];
  diags.push(...issues.map(i => toIssueDiagnostic(i, doc)));
  collection.set(doc.uri, diags);
}

/** True only inside a script body that extractScripts kept. */
function inScript(text: string, offset: number) {
  SCRIPT_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = SCRIPT_RE.exec(text))) {
    const start = m.index + m[1].length;
    if (offset >= start && offset <= start + m[2].length) {
      return !/\b(src|for)\s*=|vbs/i.test(m[1]);
    }
  }
  return false;
}

const hover: vscode.HoverProvider = {
  provideHover(doc, position) {
    const offset = doc.offsetAt(position);
    if (!inScript(doc.getText(), offset)) {
      return;
    }
    const { service, file } = sync(doc);
    const info = service.getQuickInfoAtPosition(file, offset);
    if (!info) {
      return;
    }
    const code = new vscode.MarkdownString().appendCodeblock(ts.displayPartsToString(info.displayParts), 'typescript');
    return new vscode.Hover([code, jsDoc(info.documentation, info.tags)]);
  }
};

/** For “new ActiveXObject(progId)”, the declaration of the object that ProgID creates. */
function comType(service: ts.LanguageService, file: string, offset: number): ts.DefinitionInfo[] | undefined {
  const program = service.getProgram()!, source = program.getSourceFile(file)!;
  let found: ts.NewExpression | undefined;
  const walk = (n: ts.Node) => {
    if (ts.isNewExpression(n) && n.expression.getText(source) === 'ActiveXObject' &&
        offset >= n.expression.getStart(source) && offset <= n.expression.end) {
      found = n;
    }
    ts.forEachChild(n, walk);
  };
  walk(source);
  const decl = found && program.getTypeChecker().getTypeAtLocation(found).getSymbol()?.declarations?.[0];
  if (!decl) { return; }
  const file2 = decl.getSourceFile();
  const name = ts.getNameOfDeclaration(decl) ?? decl;
  const start = name.getStart(file2);
  return [{ fileName: file2.fileName, textSpan: { start, length: name.end - start } } as ts.DefinitionInfo];
}

const definition: vscode.DefinitionProvider = {
  provideDefinition(doc, position) {
    const offset = doc.offsetAt(position);
    if (!inScript(doc.getText(), offset)) {
      return;
    }
    const { service, file } = sync(doc);
    return (comType(service, file, offset) ?? service.getDefinitionAtPosition(file, offset))?.map(d => {
      const { start, length } = d.textSpan;
      if (d.fileName === file) { // back to the .hta itself
        return new vscode.Location(doc.uri, new vscode.Range(doc.positionAt(start), doc.positionAt(start + length)));
      }
      const source = service.getProgram()!.getSourceFile(d.fileName)!;
      const a = source.getLineAndCharacterOfPosition(start);
      const b = source.getLineAndCharacterOfPosition(start + length);
      return new vscode.Location(vscode.Uri.file(d.fileName), new vscode.Range(a.line, a.character, b.line, b.character));
    });
  }
};

function schedule(doc: vscode.TextDocument, delay = 600) {
  const key = doc.uri.toString();
  clearTimeout(timers.get(key));
  timers.set(key, setTimeout(() => {
    try { check(doc); } catch (e) { console.error('[hta]', e); }
  }, delay));
}

function close(doc: vscode.TextDocument) {
  const key = doc.uri.toString();
  clearTimeout(timers.get(key)); // a pending check would bring the diagnostics back
  timers.delete(key);
  entries.get(key)?.service.dispose();
  entries.delete(key);
  collection.delete(doc.uri);
}

export function activate(context: vscode.ExtensionContext) {
  typesFile = norm(path.join(context.extensionPath, 'types', 'hta.d.ts'));
  const selector: vscode.DocumentSelector = { language: 'hta' };

  registerWeb(context, selector);
  registerTs(context, selector, sync, inScript);

  context.subscriptions.push(
    collection,
    vscode.languages.registerHoverProvider(selector, hover),
    vscode.languages.registerDefinitionProvider(selector, definition),
    vscode.workspace.onDidOpenTextDocument(d => schedule(d, 0)),
    vscode.workspace.onDidChangeTextDocument(e => schedule(e.document)),
    vscode.workspace.onDidSaveTextDocument(d => {
      if (path.basename(d.fileName) === 'jsconfig.json') {
        vscode.workspace.textDocuments.filter(isHta).forEach(h => { close(h); schedule(h, 0); });
      }
      schedule(d, 0);
    }),
    vscode.workspace.onDidCloseTextDocument(close),
    vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration('hta')) {
        vscode.workspace.textDocuments.forEach(d => schedule(d, 0));
      }
    })
  );
  vscode.workspace.textDocuments.forEach(d => schedule(d, 0));
}

export function deactivate() {
  timers.forEach(clearTimeout);
  entries.forEach(e => e.service.dispose());
}