import { getLanguageService, TokenType } from 'vscode-html-languageservice';
import { CompatibilityIssue, IEDocumentMode, VALID_IE_MODES, modeLabel, validateHTAElement } from './compatibility';

export interface DocumentModeOptions {
  /** Highest IE document mode available on the host; IE=edge resolves to this symbolic maximum. */
  maxIE?: IEDocumentMode;
  /** Mode assumed when no recognized X-UA-Compatible declaration is present. */
  fallbackMode?: IEDocumentMode;
}

export interface DocumentModeAnalysis {
  mode: IEDocumentMode;
  issues: CompatibilityIssue[];
}

const IE_TOKEN = /^IE\s*=\s*(EDGE|EMULATEIE(\d+)|\d+)$/i;
const html = getLanguageService();

/** Resolve the IE document mode selected by an X-UA-Compatible content value. */
export function resolveDocumentMode(
  content: string,
  hasDoctype: boolean,
  maxIE: IEDocumentMode = 11,
  fallbackMode: IEDocumentMode = 7
): IEDocumentMode {
  const modes: number[] = [];

  for (const part of content.split(',')) {
    const match = part.trim().match(IE_TOKEN);
    if (!match) { continue; }

    const value = match[1].toUpperCase();
    if (value === 'EDGE') {
      modes.push(maxIE);
    } else if (value.startsWith('EMULATEIE')) {
      modes.push(hasDoctype ? Number(match[2]) : 5);
    } else {
      modes.push(Number(value));
    }
  }

  const supported = modes.filter((mode): mode is IEDocumentMode =>
    (VALID_IE_MODES as readonly number[]).includes(mode) && mode <= maxIE);

  return (supported.length ? Math.max(...supported) : fallbackMode) as IEDocumentMode;
}

interface Attribute { name: string; value: string; start: number; length: number; }
interface Tag { name: string; start: number; length: number; attrs: Attribute[]; }

/** Scan start tags and the doctype, keeping original document offsets. */
function scanTags(text: string) {
  const scanner = html.createScanner(text, 0);
  const tags: Tag[] = [];
  let token = scanner.scan();
  let tag: Tag | undefined;
  let attrName = '';
  let doctype: string | undefined;

  while (token !== TokenType.EOS) {
    switch (token) {
      case TokenType.Doctype:
        doctype = scanner.getTokenText();
        break;
      case TokenType.StartTagOpen:
        tag = { name: '', start: scanner.getTokenOffset(), length: 0, attrs: [] };
        attrName = '';
        break;
      case TokenType.StartTag:
        if (tag) { tag.name = scanner.getTokenText(); }
        break;
      case TokenType.AttributeName:
        attrName = scanner.getTokenText().toLowerCase();
        break;
      case TokenType.AttributeValue: {
        if (tag) {
          let value = scanner.getTokenText();
          let start = scanner.getTokenOffset();
          if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value.endsWith(value[0])) {
            start += 1;
            value = value.slice(1, -1);
          }
          if (attrName) { tag.attrs.push({ name: attrName, value, start, length: value.length }); }
        }
        attrName = '';
        break;
      }
      case TokenType.StartTagClose:
      case TokenType.StartTagSelfClose:
        if (tag) {
          tag.length = scanner.getTokenEnd() - tag.start;
          tags.push(tag);
          tag = undefined;
        }
        break;
    }
    token = scanner.scan();
  }
  return { tags, doctype };
}

/** Standards-mode doctypes keep EmulateIE out of quirks mode. */
function hasValidDoctype(doctype: string | undefined) {
  if (!doctype) { return false; }
  const rest = doctype.trim();
  return /^html$/i.test(rest) || /strict/i.test(rest);
}

/** Derive the document mode from HTML and produce HTML-side compatibility issues. */
export function analyzeDocument(text: string, options: DocumentModeOptions = {}): DocumentModeAnalysis {
  const maxIE = options.maxIE ?? 11;
  const fallbackMode = options.fallbackMode ?? 7;
  const { tags, doctype } = scanTags(text);
  const doctypeOk = hasValidDoctype(doctype);
  const issues: CompatibilityIssue[] = [];

  const metas = tags.filter(t => t.name.toLowerCase() === 'meta' &&
    t.attrs.some(a => a.name === 'http-equiv' && a.value.trim().toLowerCase() === 'x-ua-compatible'));

  let mode = fallbackMode;
  if (!metas.length) {
    issues.push({
      code: 'HTA055',
      severity: 'information',
      message: `No X-UA-Compatible meta tag found; assuming ${modeLabel(fallbackMode)} document mode.`
    });
  } else {
    const found = metas.map(meta => {
      const contentAttr = meta.attrs.find(a => a.name === 'content');
      const content = contentAttr?.value ?? '';
      const parts = content.split(',').map(s => s.trim()).filter(Boolean);
      const invalid = parts.filter(s => !IE_TOKEN.test(s));
      if (invalid.length) {
        const at = contentAttr ?? { start: meta.start, length: meta.length };
        issues.push({
          code: 'HTA056',
          severity: 'warning',
          message: `Unrecognized X-UA-Compatible value${invalid.length > 1 ? 's' : ''}: ${invalid.join(', ')}.`,
          start: at.start,
          length: at.length
        });
      }
      const emulate = parts.find(s => /^IE\s*=\s*EmulateIE\d+$/i.test(s));
      if (emulate && !doctypeOk) {
        issues.push({
          code: 'HTA059',
          severity: 'information',
          message: `${emulate} without a valid doctype falls back to IE5 quirks mode.`,
          start: contentAttr?.start ?? meta.start,
          length: contentAttr?.length ?? meta.length
        });
      }
      return { meta, content, mode: resolveDocumentMode(content, doctypeOk, maxIE, fallbackMode) };
    });

    mode = found[0].mode;
    const conflict = found.some(f => f.mode !== mode || f.content.trim() !== found[0].content.trim());
    if (conflict) {
      for (const f of found) {
        issues.push({
          code: 'HTA057',
          severity: 'warning',
          message: `Conflicting X-UA-Compatible declarations; IE uses the first, resolving to ${modeLabel(mode)}.`,
          start: f.meta.start,
          length: f.meta.length
        });
      }
    }
  }

  for (const tag of tags) {
    const message = validateHTAElement(tag.name, mode);
    if (message) {
      issues.push({
        code: 'HTA058',
        severity: 'warning',
        message,
        start: tag.start,
        length: tag.length
      });
    }
  }
  return { mode, issues };
}
