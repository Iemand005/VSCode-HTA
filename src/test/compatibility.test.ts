import * as assert from 'assert';
import ts from 'typescript';
import { validateHTASyntax, validateHTARuntime, validateHTA, compatCode } from '../compatibility';

const parse = (code: string) =>
  ts.createSourceFile('test.js', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);

const report = (code: string, mode: 'legacy' | 'ie11') =>
  validateHTA(parse(code), mode).map(d => ({
    code: compatCode(d),
    message: ts.flattenDiagnosticMessageText(d.messageText, '\n')
  }));

suite('HTA compatibility diagnostics', () => {
  test('ES5 code with IE9+ API is clean in ie11 mode', () => {
    assert.deepStrictEqual(report('var x = []; document.addEventListener("click", function () {});', 'ie11'), []);
  });

  test('let/const are allowed in ie11 mode and flagged in legacy mode', () => {
    assert.deepStrictEqual(report('let x = []; const y = 1;', 'ie11'), []);
    assert.deepStrictEqual(report('let x = []; const y = 1;', 'legacy'), [
      { code: 'HTA008', message: 'let/const declarations are not supported in legacy HTA mode.' },
      { code: 'HTA008', message: 'let/const declarations are not supported in legacy HTA mode.' }
    ]);
  });

  test('ES2015 syntax is flagged in both modes with HTA codes', () => {
    const found = report('var f = x => x;', 'ie11');
    assert.deepStrictEqual(found, [
      { code: 'HTA001', message: 'Arrow functions are not supported in IE11 HTA mode.' }
    ]);
  });

  test('runtime APIs unsupported in IE11 are flagged even with ES5 syntax', () => {
    assert.deepStrictEqual(report('var m = new Map(); var a = Array.from([]);', 'ie11'), [
      { code: 'HTA016', message: 'Map is not supported in IE11 HTA mode.' },
      { code: 'HTA025', message: 'Array.from is not supported in IE11 HTA mode.' }
    ]);
  });

  test('IE9+ DOM APIs are flagged in legacy mode only', () => {
    assert.deepStrictEqual(report('document.addEventListener("click", fn);', 'legacy'), [
      { code: 'HTA043', message: 'addEventListener is not supported in legacy HTA mode.' }
    ]);
    assert.deepStrictEqual(report('document.addEventListener("click", fn);', 'ie11'), []);
  });

  test('locally declared names are not mistaken for unsupported globals', () => {
    assert.deepStrictEqual(report('function Map() {} var m = new Map();', 'ie11'), []);
  });

  test('diagnostics carry TS category, custom code and source range', () => {
    const src = parse('var f = () => 1;');
    const [d] = validateHTASyntax(src, 'ie11');
    assert.strictEqual(d.category, ts.DiagnosticCategory.Error);
    assert.strictEqual(d.code, 90001);
    assert.strictEqual(src.text.slice(d.start, d.start! + d.length!), '() => 1');
    assert.strictEqual(compatCode(d), 'HTA001');
  });
});
