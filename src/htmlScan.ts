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
          let value = scanner.getTokenText();
          let start = scanner.getTokenOffset();
          let end = scanner.getTokenEnd();
          const quote = value[0] === '"' || value[0] === "'" ? value[0] : undefined;
          if (quote) {
            start += 1;
            if (value.length >= 2 && value.endsWith(quote)) {
              value = value.slice(1, -1);
              end -= 1;
            } else {
              value = value.slice(1);
            }
          }
          attr.value = value;
          attr.valueStart = start;
          attr.valueEnd = end;
          attr.quote = quote;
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
