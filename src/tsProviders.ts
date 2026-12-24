import * as vscode from 'vscode';
import ts from 'typescript';

/** Description plus @param, @returns and other tags, as Markdown. */
export function jsDoc(documentation?: ts.SymbolDisplayPart[], tags?: ts.JSDocTagInfo[]) {
  const lines = [ts.displayPartsToString(documentation),
  ...(tags ?? []).map(t => `*@${t.name}* ${ts.displayPartsToString(t.text)}`)];
  return new vscode.MarkdownString(lines.filter(Boolean).join('\n\n'));
}

type Sync = (d: vscode.TextDocument) => { service: ts.LanguageService; file: string };
type InScript = (text: string, offset: number) => boolean;
const text = (p?: ts.SymbolDisplayPart[]) => ts.displayPartsToString(p);

export function registerTs(context: vscode.ExtensionContext, selector: vscode.DocumentSelector, sync: Sync, inScript: InScript) {
  const span = (d: vscode.TextDocument, s: ts.TextSpan) =>
    new vscode.Range(d.positionAt(s.start), d.positionAt(s.start + s.length));
  /** Location in the .hta itself, or in a .d.ts / .js file. */
  const location = (d: vscode.TextDocument, fileName: string, s: ts.TextSpan) => {
    const { service, file } = sync(d);
    if (fileName === file) { return new vscode.Location(d.uri, span(d, s)); }
    const src = service.getProgram()!.getSourceFile(fileName)!;
    const a = src.getLineAndCharacterOfPosition(s.start), b = src.getLineAndCharacterOfPosition(s.start + s.length);
    return new vscode.Location(vscode.Uri.file(fileName), new vscode.Range(a.line, a.character, b.line, b.character));
  };
  /** Service and offset, only when the cursor is in a script. */
  const at = (d: vscode.TextDocument, p: vscode.Position) => {
    const offset = d.offsetAt(p);
    return inScript(d.getText(), offset) ? Object.assign(sync(d), { offset }) : undefined;
  };
  const kinds: Record<string, vscode.CompletionItemKind> = {
    method: vscode.CompletionItemKind.Method, function: vscode.CompletionItemKind.Function,
    property: vscode.CompletionItemKind.Property, var: vscode.CompletionItemKind.Variable,
    keyword: vscode.CompletionItemKind.Keyword, interface: vscode.CompletionItemKind.Interface
  };
  type Item = vscode.CompletionItem & { doc: vscode.TextDocument; offset: number };
  const l = vscode.languages;

  context.subscriptions.push(
    l.registerCompletionItemProvider(selector, {
      provideCompletionItems(d, p) {
        const c = at(d, p);
        return c && c.service.getCompletionsAtPosition(c.file, c.offset, {})?.entries.map(e => {
          const item = new vscode.CompletionItem(e.name, kinds[e.kind]) as Item;
          item.sortText = e.sortText;
          if (e.insertText) { item.insertText = e.insertText; }
          if (e.replacementSpan) { item.range = span(d, e.replacementSpan); }
          item.doc = d;
          item.offset = c.offset;
          return item;
        });
      },
      resolveCompletionItem(item: Item) {
        const { service, file } = sync(item.doc);
        const info = service.getCompletionEntryDetails(file, item.offset, String(item.label), {}, undefined, {}, undefined);
        if (info) {
          item.detail = text(info.displayParts);
          item.documentation = jsDoc(info.documentation, info.tags);
        }
        return item;
      }
    }, '.', '"', "'", '@', '{', '<', '#'),

    l.registerCompletionItemProvider(selector, {
      provideCompletionItems(d, p) {
        const c = at(d, p);
        const line = d.lineAt(p.line).text;
        const typed = /\/\*\*\s*$/.exec(line.slice(0, p.character));
        if (!c || !typed) { return; }
        // An unclosed /** swallows the code below it, so close it in a temporary copy first.
        const entry = c as typeof c & { text: string; version: number };
        const { text: saved, version } = entry;
        if (!/^[ \t]*\*\//.test(line.slice(p.character))) {
          entry.text = saved.slice(0, c.offset) + ' */' + saved.slice(c.offset);
          entry.version = -2 - version;
        }
        const doc = c.service.getDocCommentTemplateAtPosition(c.file, c.offset, { generateReturnInDocTemplate: true });
        entry.text = saved;
        entry.version = version;
        const template = doc?.newText ?? '/** */';
        // Same placeholder order as VS Code: each {*} and description, then the summary line.
        let n = 1;
        let body = template.replace(/\r/g, '').replace(/\$/g, '\\$')
          .replace(/^[ \t]*(?=(\/|[ ]\*))/gm, '')
          .replace(/^(\/\*\*\s*\*[ \t]*)$/m, '$1$$0')
          .replace(/\* @param([ \t]\{[^\n]*\})?[ \t]+(\S+)[ \t]*$/gm, (_all, type: string | undefined, name: string) => {
            const shown = type === ' {any}' || type === ' {*}' || !type ? `{\${${n++}:*}}` : type.trim();
            return `* @param ${shown} ${name} \${${n++}}`;
          })
          .replace(/\* @returns[ \t]*$/gm, () => `* @returns \${${n++}}`);
        if (!body.includes('\n')) { body = '/** $0 */'; }
        const item = new vscode.CompletionItem('/** */', vscode.CompletionItemKind.Text);
        item.detail = 'JSDoc comment';
        item.preselect = true; // so Enter accepts it
        item.sortText = '\0';
        item.insertText = new vscode.SnippetString(body);
        const rest = /^\s*\*\//.exec(line.slice(p.character));
        item.range = new vscode.Range(p.line, typed.index, p.line, p.character + (rest ? rest[0].length : 0));
        return [item];
      }
    }, '*'),

    l.registerSignatureHelpProvider(selector, {
      provideSignatureHelp(d, p) {
        const c = at(d, p);
        const help = c && c.service.getSignatureHelpItems(c.file, c.offset, {});
        if (!help) { return; }
        const result = new vscode.SignatureHelp();
        result.activeSignature = help.selectedItemIndex;
        result.activeParameter = help.argumentIndex;
        result.signatures = help.items.map(i => {
          const params = i.parameters.map(x => text(x.displayParts));
          const label = text(i.prefixDisplayParts) + params.join(text(i.separatorDisplayParts)) + text(i.suffixDisplayParts);
          const sig = new vscode.SignatureInformation(label, jsDoc(i.documentation, i.tags));
          sig.parameters = i.parameters.map((x, n) => new vscode.ParameterInformation(params[n], jsDoc(x.documentation)));
          return sig;
        });
        return result;
      }
    }, '(', ','),

    l.registerTypeDefinitionProvider(selector, {
      provideTypeDefinition(d, p) {
        const c = at(d, p);
        return c && c.service.getTypeDefinitionAtPosition(c.file, c.offset)?.map(x => location(d, x.fileName, x.textSpan));
      }
    }),

    l.registerReferenceProvider(selector, {
      provideReferences(d, p) {
        const c = at(d, p);
        return c && c.service.getReferencesAtPosition(c.file, c.offset)?.map(x => location(d, x.fileName, x.textSpan));
      }
    }),

    l.registerDocumentHighlightProvider(selector, {
      provideDocumentHighlights(d, p) {
        const c = at(d, p);
        return c && c.service.getDocumentHighlights(c.file, c.offset, [c.file])?.[0]
          .highlightSpans.map(x => new vscode.DocumentHighlight(span(d, x.textSpan)));
      }
    }),

    l.registerRenameProvider(selector, {
      provideRenameEdits(d, p, newName) {
        const c = at(d, p);
        if (!c) { return; }
        const found = c.service.findRenameLocations(c.file, c.offset, false, false, {});
        if (!found || found.some(x => x.fileName !== c.file)) {
          throw new Error('Only names declared and used in this HTA can be renamed.');
        }
        const edit = new vscode.WorkspaceEdit();
        found.forEach(x => edit.replace(d.uri, span(d, x.textSpan), newName));
        return edit;
      }
    }),

    l.registerDocumentSymbolProvider(selector, {
      provideDocumentSymbols(d) {
        const { service, file } = sync(d);
        const convert = (n: ts.NavigationTree): vscode.DocumentSymbol => {
          const range = span(d, n.spans[0]);
          const symbol = new vscode.DocumentSymbol(n.text, '',
            n.kind === 'function' ? vscode.SymbolKind.Function : vscode.SymbolKind.Variable,
            range, n.nameSpan ? span(d, n.nameSpan) : range);
          symbol.children = (n.childItems ?? []).map(convert);
          return symbol;
        };
        return (service.getNavigationTree(file).childItems ?? []).map(convert);
      }
    }),

    l.registerFoldingRangeProvider(selector, {
      provideFoldingRanges(d) {
        const { service, file } = sync(d);
        return service.getOutliningSpans(file).map(s => new vscode.FoldingRange(
          d.positionAt(s.textSpan.start).line, d.positionAt(s.textSpan.start + s.textSpan.length).line - 1
        )).filter(r => r.end > r.start);
      }
    }),

    l.registerCodeActionsProvider(selector, {
      provideCodeActions(d, range, ctx) {
        const { service, file } = sync(d);
        const codes = ctx.diagnostics.filter(x => x.source === 'hta').map(x => Number(x.code));
        return service.getCodeFixesAtPosition(file, d.offsetAt(range.start), d.offsetAt(range.end), codes, {}, {})
          .filter(f => f.changes.every(c => c.fileName === file))
          .map(f => {
            const action = new vscode.CodeAction(f.description, vscode.CodeActionKind.QuickFix);
            action.edit = new vscode.WorkspaceEdit();
            f.changes.forEach(c => c.textChanges.forEach(t => action.edit!.replace(d.uri, span(d, t.span), t.newText)));
            return action;
          });
      }
    })
  );
}