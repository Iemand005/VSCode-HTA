import { getLanguageService, TokenType } from 'vscode-html-languageservice';

export interface HtmlAttribute {
  /** Lowercased attribute name. */
  name: string;
  /** Attribute value without surrounding quotes ('' when absent). */
  value: string;
  /** Offset of the first character of the value inside the quotes, or of the unquoted value. */
  valueStart?: number;
  /** Offset just past the last character of the value. */
  valueEnd?: number;
  /** Quote character, when the value was quoted. */
  quote?: '"' | "'";
  /** True when a quoted value had a matching closing quote. */
  closed?: boolean;
}

export interface HtmlTag {
  /** Lowercased tag name. */
  name: string;
  start: number;
  /** Offset just past the '>' of the opening tag, or the end of the scanned input. */
  end: number;
  attrs: HtmlAttribute[];
}

const html = getLanguageService();

/** Scan start tags and doctype with their original document offsets. */
export function scanHtml(text: string): { tags: HtmlTag[]; doctype?: string } {
  const scanner = html.createScanner(text, 0);
  const tags: HtmlTag[] = [];
  let token = scanner.scan();
  let doctype: string | undefined;
  let tag: HtmlTag | undefined;
  let attrName = '';
  let attr: HtmlAttribute | undefined;

  while (token !== TokenType.EOS) {
    switch (token) {
      case TokenType.Doctype:
        doctype = scanner.getTokenText();
        break;
      case TokenType.StartTagOpen:
        tag = { name: '', start: scanner.getTokenOffset(), end: 0, attrs: [] };
        attr = undefined;
        attrName = '';
        break;
      case TokenType.StartTag:
        if (tag) { tag.name = scanner.getTokenText().toLowerCase(); }
        break;
      case TokenType.AttributeName:
        attrName = scanner.getTokenText().toLowerCase();
        attr = attrName ? { name: attrName, value: '' } : undefined;
        if (tag && attr) { tag.attrs.push(attr); }
        break;
      case TokenType.AttributeValue: {
        if (attr) {
          const raw = scanner.getTokenText();
          const tokenStart = scanner.getTokenOffset();
          const quote = raw[0] === '"' || raw[0] === "'" ? raw[0] : undefined;
          if (quote) {
            const inner = raw.slice(1);
            const close = inner.indexOf(quote);
            const breakAt = inner.search(/[<\r\n]/);
            // Don't let an unfinished quote swallow following tags or lines.
            const limit = breakAt !== -1 && (close === -1 || breakAt < close) ? breakAt : close;
            attr.value = limit !== -1 ? inner.slice(0, limit) : inner;
            attr.valueStart = tokenStart + 1;
            attr.valueEnd = limit !== -1 ? tokenStart + 1 + limit : scanner.getTokenEnd();
            attr.quote = quote;
            attr.closed = limit !== -1 && limit === close;
          } else {
            attr.value = raw;
            attr.valueStart = tokenStart;
            attr.valueEnd = scanner.getTokenEnd();
          }
        }
        attrName = '';
        break;
      }
      case TokenType.StartTagClose:
      case TokenType.StartTagSelfClose:
        if (tag) {
          tag.end = scanner.getTokenEnd();
          tags.push(tag);
          tag = undefined;
          attr = undefined;
        }
        break;
    }
    token = scanner.scan();
  }
  // An unfinished tag at the cursor still provides context for completions.
  if (tag && tag.name) {
    tag.end = text.length;
    tags.push(tag);
  }
  return { tags, doctype };
}
