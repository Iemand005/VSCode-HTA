import * as vscode from 'vscode';
import { getLanguageService, newHTMLDataProvider, TextDocument, Node, CompletionList } from 'vscode-html-languageservice';
import { getCSSLanguageService } from 'vscode-css-languageservice';
import { formatHta } from './format';
import { xuaCompletions } from './xuaCompletions';

const attrs = ['applicationName', 'border', 'borderStyle', 'caption', 'contextMenu', 'icon', 'innerBorder',
  'maximizeButton', 'minimizeButton', 'navigable', 'scroll', 'scrollFlat', 'selection', 'showInTaskbar',
  'singleInstance', 'sysMenu', 'version', 'windowState'];
const html = getLanguageService({
  customDataProviders: [newHTMLDataProvider('hta', {
    version: 1.1, tags: [{ name: 'HTA:APPLICATION', attributes: attrs.map(name => ({ name })) }]
  })]
});
const css = getCSSLanguageService();

const lsDoc = (d: vscode.TextDocument) => TextDocument.create(d.uri.toString(), 'html', d.version, d.getText());
const range = (r: { start: { line: number; character: number }; end: { line: number; character: number } }) =>
  new vscode.Range(r.start.line, r.start.character, r.end.line, r.end.character);

/** Returns the <style> and <script> bodies. */
function regions(doc: TextDocument) {
  const found: { tag: string; start: number; end: number }[] = [];
  const walk = (n: Node) => {
    const tag = n.tag?.toLowerCase();
    if ((tag === 'style' || tag === 'script') && n.startTagEnd !== undefined) {
      found.push({ tag, start: n.startTagEnd, end: n.endTagStart ?? n.end });
    }
    n.children.forEach(walk);
  };
  html.parseHTMLDocument(doc).roots.forEach(walk);
  return found;
}

/** Which language the cursor is in, plus the CSS-only virtual document. */
function at(d: vscode.TextDocument, position: vscode.Position) {
  const doc = lsDoc(d), offset = d.offsetAt(position), all = regions(doc);
  const here = all.find(r => offset >= r.start && offset <= r.end)?.tag;
  const src = doc.getText();
  let out = src.replace(/[^\r\n]/g, ' ');
  for (const r of all.filter(r => r.tag === 'style')) {
    out = out.slice(0, r.start) + src.slice(r.start, r.end) + out.slice(r.end);
  }
  return { doc, here, cssDoc: TextDocument.create(doc.uri, 'css', d.version, out) };
}

function items(list: CompletionList) {
  return list.items.map(i => {
    const item = new vscode.CompletionItem(i.label, i.kind ? i.kind - 1 : undefined);
    const edit = i.textEdit;
    if (edit) {
      item.range = range('range' in edit ? edit.range : edit.replace);
      item.insertText = i.insertTextFormat === 2 ? new vscode.SnippetString(edit.newText) : edit.newText;
    }
    item.sortText = i.sortText;
    item.filterText = i.filterText;
    return item;
  });
}

function markdown(value: any): vscode.MarkdownString[] {
  return ([] as any[]).concat(value).map(v => new vscode.MarkdownString(typeof v === 'string' ? v : v.value));
}

export function registerWeb(context: vscode.ExtensionContext, selector: vscode.DocumentSelector) {
  const problems = vscode.languages.createDiagnosticCollection('hta-css');
  const validate = (d: vscode.TextDocument) => {
    if (d.languageId !== 'hta') { return; }
    const { cssDoc } = at(d, new vscode.Position(0, 0));
    problems.set(d.uri, css.doValidation(cssDoc, css.parseStylesheet(cssDoc)).map(p =>
      new vscode.Diagnostic(range(p.range), p.message, vscode.DiagnosticSeverity.Warning)));
  };

  context.subscriptions.push(
    problems,
    vscode.languages.registerCompletionItemProvider(selector, {
      provideCompletionItems(d, position) {
        const { doc, here, cssDoc } = at(d, position);
        if (here === 'script') { return; } // TypeScript handles this
        const xua = xuaCompletions(doc.getText(), d.offsetAt(position));
        if (xua) {
          return xua.map(v => {
            const item = new vscode.CompletionItem(v.label, vscode.CompletionItemKind.Value);
            item.detail = v.detail;
            item.documentation = new vscode.MarkdownString(v.documentation);
            item.range = new vscode.Range(d.positionAt(v.range.start), d.positionAt(v.range.end));
            return item;
          });
        }
        return items(here === 'style'
          ? css.doComplete(cssDoc, position, css.parseStylesheet(cssDoc))
          : html.doComplete(doc, position, html.parseHTMLDocument(doc)));
      }
    }, '<', '/', '=', '"', "'", ':', '-', ' '),
    vscode.languages.registerHoverProvider(selector, {
      provideHover(d, position) {
        const { doc, here, cssDoc } = at(d, position);
        if (here === 'script') { return; }
        const h = here === 'style'
          ? css.doHover(cssDoc, position, css.parseStylesheet(cssDoc))
          : html.doHover(doc, position, html.parseHTMLDocument(doc));
        return h ? new vscode.Hover(markdown(h.contents), h.range && range(h.range)) : undefined;
      }
    }),
    vscode.languages.registerDocumentFormattingEditProvider(selector, {
      provideDocumentFormattingEdits(d, o) {
        const text = d.getText();
        let result = formatHta(text, { tabSize: o.tabSize, insertSpaces: o.insertSpaces });
        if (d.eol === vscode.EndOfLine.CRLF) { result = result.replace(/\n/g, '\r\n'); }
        const all = new vscode.Range(d.positionAt(0), d.positionAt(text.length));
        return result === text ? [] : [vscode.TextEdit.replace(all, result)];
      }
    }),
    vscode.languages.registerFoldingRangeProvider(selector, {
      provideFoldingRanges(d) {
        return html.getFoldingRanges(lsDoc(d)).map(r => new vscode.FoldingRange(r.startLine, r.endLine));
      }
    }),
    vscode.languages.registerLinkedEditingRangeProvider(selector, {
      provideLinkedEditingRanges(d, position) {
        const { doc, here } = at(d, position);
        const found = here ? null : html.findLinkedEditingRanges(doc, position, html.parseHTMLDocument(doc));
        return found ? new vscode.LinkedEditingRanges(found.map(range)) : undefined;
      }
    }),
    vscode.languages.registerColorProvider(selector, {
      provideDocumentColors(d) {
        const { cssDoc } = at(d, new vscode.Position(0, 0));
        return css.findDocumentColors(cssDoc, css.parseStylesheet(cssDoc)).map(c => new vscode.ColorInformation(
          range(c.range), new vscode.Color(c.color.red, c.color.green, c.color.blue, c.color.alpha)));
      },
      provideColorPresentations(color, ctx) {
        const { cssDoc } = at(ctx.document, ctx.range.start);
        return css.getColorPresentations(cssDoc, css.parseStylesheet(cssDoc), color, ctx.range).map(p => {
          const result = new vscode.ColorPresentation(p.label);
          if (p.textEdit) { result.textEdit = vscode.TextEdit.replace(range(p.textEdit.range), p.textEdit.newText); }
          return result;
        });
      }
    }),
    vscode.workspace.onDidOpenTextDocument(validate),
    vscode.workspace.onDidChangeTextDocument(e => {
      validate(e.document);
      // Close a tag after typing > or /
      const editor = vscode.window.activeTextEditor, change = e.contentChanges[0];
      if (editor?.document !== e.document || e.document.languageId !== 'hta' ||
        e.contentChanges.length !== 1 || (change.text !== '>' && change.text !== '/')) { return; }
      const position = e.document.positionAt(change.rangeOffset + 1);
      const { doc, here } = at(e.document, position);
      if (here && change.text === '/') { return; }
      const snippet = html.doTagComplete(doc, position, html.parseHTMLDocument(doc));
      if (snippet) {
        setTimeout(() => editor.insertSnippet(new vscode.SnippetString(snippet), position), 0);
      }
    }),
    vscode.workspace.onDidCloseTextDocument(d => problems.delete(d.uri))
  );
  vscode.workspace.textDocuments.forEach(validate);
}