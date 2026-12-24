import * as assert from 'assert';
import { resolveDocumentMode, analyzeDocument } from '../documentMode';

suite('HTA document mode detection', () => {
  test('resolves documented X-UA-Compatible values', () => {
    const cases: [string, boolean, number][] = [
      ['IE=edge', true, 11], ['IE=11', true, 11], ['IE=10', true, 10], ['IE=9', true, 9],
      ['IE=8', true, 8], ['IE=7', true, 7], ['IE=EmulateIE8', true, 8], ['IE=EmulateIE8', false, 5]
    ];
    for (const [content, doctype, expected] of cases) {
      assert.strictEqual(resolveDocumentMode(content, doctype), expected, content);
    }
  });

  test('IE=edge is a configurable symbolic maximum, not Chromium Edge', () => {
    assert.strictEqual(resolveDocumentMode('IE=edge', true, 9), 9);
    assert.strictEqual(resolveDocumentMode('IE=edge, IE=9', true, 9), 9);
    assert.strictEqual(resolveDocumentMode('IE=11', true, 9, 8), 8);
    assert.strictEqual(resolveDocumentMode('bogus', true, 11, 5), 5);
  });

  test('missing X-UA-Compatible emits an informational fallback diagnostic', () => {
    const result = analyzeDocument('<html><body></body></html>');
    assert.strictEqual(result.mode, 7);
    assert.deepStrictEqual(result.issues.map(i => i.code), ['HTA055']);
    assert.strictEqual(result.issues[0].severity, 'information');
    assert.match(result.issues[0].message, /assuming IE7/);
  });

  test('detected mode drives HTA:APPLICATION warning on its opening tag', () => {
    const html = '<html>\n<head>\n<meta http-equiv="X-UA-Compatible" content="IE=edge">\n</head>\n<HTA:APPLICATION ID="app">\n</html>';
    const result = analyzeDocument(html);
    assert.strictEqual(result.mode, 11);
    assert.deepStrictEqual(result.issues.map(i => i.code), ['HTA058']);
    const tag = '<HTA:APPLICATION ID="app">';
    assert.strictEqual(html.slice(result.issues[0].start, result.issues[0].start! + result.issues[0].length!), tag);
    assert.strictEqual(result.issues[0].severity, 'warning');

    const ie9 = html.replace('IE=edge', 'IE=9');
    assert.deepStrictEqual(analyzeDocument(ie9).issues, []);
  });

  test('warns on invalid X-UA-Compatible values', () => {
    const result = analyzeDocument('<meta http-equiv="X-UA-Compatible" content="IE=11, IE=foo">');
    assert.strictEqual(result.mode, 11);
    assert.deepStrictEqual(result.issues.map(i => i.code), ['HTA056']);
    assert.match(result.issues[0].message, /IE=foo/);
  });

  test('warns about conflicting meta declarations', () => {
    const html = '<meta http-equiv="X-UA-Compatible" content="IE=9"><meta http-equiv="X-UA-Compatible" content="IE=11">';
    const result = analyzeDocument(html);
    assert.strictEqual(result.mode, 9);
    assert.deepStrictEqual(result.issues.map(i => i.code), ['HTA057', 'HTA057']);
    assert.match(result.issues[0].message, /resolving to IE9/);
  });

  test('EmulateIE without a valid doctype resolves to IE5 and emits an info diagnostic', () => {
    const quirks = analyzeDocument('<meta http-equiv="X-UA-Compatible" content="IE=EmulateIE8">');
    assert.strictEqual(quirks.mode, 5);
    assert.deepStrictEqual(quirks.issues.map(i => i.code), ['HTA059']);

    const standards = analyzeDocument('<!DOCTYPE html><meta http-equiv="X-UA-Compatible" content="IE=EmulateIE8">');
    assert.strictEqual(standards.mode, 8);
    assert.deepStrictEqual(standards.issues, []);
  });

  test('honors custom fallback and maxIE options', () => {
    assert.strictEqual(analyzeDocument('<html></html>', { fallbackMode: 9 }).mode, 9);
    assert.strictEqual(
      analyzeDocument('<meta http-equiv="X-UA-Compatible" content="IE=edge">', { maxIE: 9 }).mode,
      9
    );
  });
});
