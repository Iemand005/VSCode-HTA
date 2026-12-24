import ts from 'typescript';
import { getLanguageService, TextDocument, Node } from 'vscode-html-languageservice';
import { getCSSLanguageService } from 'vscode-css-languageservice';

const html = getLanguageService();
const css = getCSSLanguageService();
export interface FormatOptions { tabSize: number; insertSpaces: boolean; }

function formatJs(code: string, o: FormatOptions) {
  const service = ts.createLanguageService({
    getCompilationSettings: () => ({ allowJs: true, noLib: true }),
    getScriptFileNames: () => ['/format.js'],
    getScriptVersion: () => '1',
    getScriptSnapshot: f => f === '/format.js' ? ts.ScriptSnapshot.fromString(code) : undefined,
    getCurrentDirectory: () => '/',
    getDefaultLibFileName: () => '',
    fileExists: f => f === '/format.js',
    readFile: () => undefined
  });
  const edits = service.getFormattingEditsForDocument('/format.js', {
    ...ts.getDefaultFormatCodeSettings('\n'),
    tabSize: o.tabSize, indentSize: o.tabSize, convertTabsToSpaces: o.insertSpaces
  });
  service.dispose();
  return [...edits].sort((a, b) => b.span.start - a.span.start).reduce(
    (s, e) => s.slice(0, e.span.start) + e.newText + s.slice(e.span.start + e.span.length), code);
}

function formatCss(code: string, o: FormatOptions) {
  const doc = TextDocument.create('file:///format.css', 'css', 1, code);
  return TextDocument.applyEdits(doc, css.format(doc, undefined, o));
}

/** Formats the markup, then each script and style body in its own language. */
export function formatHta(source: string, o: FormatOptions) {
  const input = TextDocument.create('file:///a.hta', 'html', 1, source.replace(/\r\n/g, '\n'));
  const out = TextDocument.applyEdits(input, html.format(input, undefined, o));
  const doc = TextDocument.create('file:///a.hta', 'html', 1, out);
  const blocks: Node[] = [];
  const walk = (n: Node) => {
    const tag = n.tag?.toLowerCase();
    if ((tag === 'script' || tag === 'style') && n.startTagEnd !== undefined && n.endTagStart !== undefined) {
      blocks.push(n);
    }
    n.children.forEach(walk);
  };
  html.parseHTMLDocument(doc).roots.forEach(walk);

  const unit = o.insertSpaces ? ' '.repeat(o.tabSize) : '\t';
  let result = out;
  for (const n of blocks.reverse()) { // from the end, so earlier offsets stay valid
    const body = out.slice(n.startTagEnd, n.endTagStart);
    const lang = `${n.attributes?.language ?? ''} ${n.attributes?.type ?? ''}`;
    if (!body.trim() || /vbs/i.test(lang)) { continue; }
    // Drop blank lines at both ends and the common indent before formatting.
    const code = body.replace(/^\s*\n/, '').trimEnd();
    const formatted = (n.tag!.toLowerCase() === 'style' ? formatCss : formatJs)(code.trimStart(), o).trim();
    const indent = /[ \t]*$/.exec(out.slice(0, n.start))![0];
    const lines = formatted.split('\n').map(l => l ? indent + unit + l : l).join('\n');
    result = result.slice(0, n.startTagEnd) + '\n' + lines + '\n' + indent + result.slice(n.endTagStart);
  }
  return result;
}
