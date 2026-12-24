import { scanHtml } from './htmlScan';

export interface XUACompletion {
  label: string;
  detail: string;
  documentation: string;
  /** Whole-value replacement range (excludes surrounding quotes). */
  range: { start: number; end: number };
}

const modern = 'Standards-conforming value';
const legacy = 'Legacy Internet Explorer-specific value';
const emulate = 'Legacy Internet Explorer-specific value (EmulateIE)';

/** All supported X-UA-Compatible values, with standards vs legacy distinctions. */
export const XUA_VALUES: ReadonlyArray<{ label: string; detail: string; documentation: string }> = [
  {
    label: 'IE=edge',
    detail: modern,
    documentation: 'Standards-conforming X-UA-Compatible value. Uses the highest document mode available in the installed Internet Explorer engine (not Chromium Edge).'
  },
  ...[11, 10, 9, 8, 7, 5].map(n => ({
    label: `IE=${n}`,
    detail: legacy,
    documentation: `Legacy Internet Explorer-specific value that forces IE${n} standards mode. Prefer IE=edge for standards-conforming markup.`
  })),
  ...[11, 10, 9, 8, 7].map(n => ({
    label: `IE=EmulateIE${n}`,
    detail: emulate,
    documentation: `Legacy Internet Explorer-specific value: uses standards mode when a valid <!DOCTYPE> is present, otherwise IE5 quirks mode. Prefer IE=edge for standards-conforming markup.`
  }))
];

/** Completions for the content value of <meta http-equiv="X-UA-Compatible">. */
export function xuaCompletions(text: string, offset: number): XUACompletion[] | undefined {
  const { tags } = scanHtml(text);
  const tag = tags.find(t => offset >= t.start && offset <= t.end && t.name === 'meta' &&
    t.attrs.some(a => a.name === 'http-equiv' && a.value.trim().toLowerCase() === 'x-ua-compatible'));
  if (!tag) { return; }

  const content = tag.attrs.find(a => a.name === 'content');
  if (content?.valueStart === undefined || content.valueEnd === undefined ||
      offset < content.valueStart || offset > content.valueEnd) {
    return;
  }

  // Replace the whole typed value (or the whole closed value), never surrounding HTML.
  const end = content.closed ? Math.max(offset, content.valueEnd) : offset;
  const range = { start: content.valueStart, end };
  const typed = text.slice(content.valueStart, offset).trim().toLowerCase();
  const matches = !typed ? XUA_VALUES : XUA_VALUES.filter(v => {
    const label = v.label.toLowerCase();
    return label.startsWith(typed) || (!typed.startsWith('ie=') && label.includes(typed));
  });
  return matches.map(v => ({ ...v, range }));
}
