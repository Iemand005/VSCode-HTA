import * as assert from 'assert';
import { xuaCompletions, XUA_VALUES } from '../xuaCompletions';

const all = XUA_VALUES.map(v => v.label);
const emulate = all.filter(l => l.startsWith('IE=Emulate'));

/** Completion labels at a cursor marked with '|' in the HTML. */
const at = (html: string) => {
  const offset = html.indexOf('|');
  assert.notStrictEqual(offset, -1, 'cursor marker required');
  const text = html.slice(0, offset) + html.slice(offset + 1);
  const result = xuaCompletions(text, offset);
  return { text, offset, labels: result?.map(v => v.label), result };
};

suite('X-UA-Compatible completions', () => {
  test('offers all values after content="', () => {
    const r = at('<meta http-equiv="X-UA-Compatible" content="|');
    assert.deepStrictEqual(r.labels, all);
    assert.strictEqual(all.length, 12);
    assert.strictEqual(r.text.slice(r.result![0].range.start, r.result![0].range.end), '');
  });

  test('offers all values after IE=', () => {
    const r = at('<meta http-equiv="X-UA-Compatible" content="IE=|');
    assert.deepStrictEqual(r.labels, all);
    assert.strictEqual(r.text.slice(r.result![0].range.start, r.result![0].range.end), 'IE=');
  });

  test('offers only EmulateIE values after IE=Emulate', () => {
    const r = at('<meta http-equiv="X-UA-Compatible" content="IE=Emulate|');
    assert.deepStrictEqual(r.labels, emulate);
    assert.strictEqual(emulate.length, 5);
    const replacement = r.text.slice(r.result![0].range.start, r.result![0].range.end);
    assert.strictEqual(replacement, 'IE=Emulate');
  });

  test('filters by the typed prefix and replaces the whole value', () => {
    const r = at('<meta http-equiv="X-UA-Compatible" content="IE=1|');
    assert.deepStrictEqual(r.labels, ['IE=11', 'IE=10']);
    assert.strictEqual(r.text.slice(r.result![0].range.start, r.result![0].range.end), 'IE=1');
  });

  test('handles reversed attribute order, single quotes and whitespace', () => {
    const r = at("<meta  content='IE=Emulate|'  HTTP-EQUIV = 'x-ua-compatible' >");
    assert.deepStrictEqual(r.labels, emulate);
    assert.strictEqual(r.text.slice(r.result![0].range.start, r.result![0].range.end), 'IE=Emulate');
    // Quotes stay outside the replacement range.
    assert.strictEqual(r.text[r.result![0].range.start - 1], "'");
    assert.strictEqual(r.text[r.result![0].range.end], "'");
  });

  test('replaces an existing value without leaving trailing characters', () => {
    const r = at('<meta http-equiv="X-UA-Compatible" content="IE=|11">');
    assert.deepStrictEqual(r.labels, all);
    assert.strictEqual(r.text.slice(r.result![0].range.start, r.result![0].range.end), 'IE=11');
  });

  test('unfinished tag does not capture following HTML in its replacement range', () => {
    const r = at('<meta http-equiv="X-UA-Compatible" content="|\n<meta http-equiv="X-UA-Compatible" content="IE=11">');
    assert.deepStrictEqual(r.labels, all);
    assert.strictEqual(r.text.slice(r.result![0].range.start, r.result![0].range.end), '');
  });

  test('does not trigger in unrelated attributes, tags, comments or text', () => {
    assert.strictEqual(at('<meta name="X-UA-Compatible" content="|').labels, undefined);
    assert.strictEqual(at('<div http-equiv="X-UA-Compatible" content="|').labels, undefined);
    assert.strictEqual(at('<meta http-equiv="X-UA-Compatible" name="|').labels, undefined);
    assert.strictEqual(at('<!-- <meta http-equiv="X-UA-Compatible" content="| -->').labels, undefined);
    assert.strictEqual(at('IE=Emulate|').labels, undefined);
    assert.strictEqual(at('<script>var s = \'<meta http-equiv="X-UA-Compatible" content="|\';</script>').labels, undefined);
  });

  test('descriptions distinguish standards-conforming edge from legacy IE values', () => {
    const edge = XUA_VALUES.find(v => v.label === 'IE=edge')!;
    const numeric = XUA_VALUES.find(v => v.label === 'IE=9')!;
    const emulated = XUA_VALUES.find(v => v.label === 'IE=EmulateIE8')!;
    assert.match(edge.detail, /Standards-conforming/);
    assert.match(edge.documentation, /not Chromium Edge/);
    assert.match(numeric.detail, /Legacy Internet Explorer-specific/);
    assert.match(emulated.detail, /Legacy Internet Explorer-specific/);
    assert.match(emulated.documentation, /DOCTYPE/);
  });
});
