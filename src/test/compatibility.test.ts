import * as assert from 'assert';
import ts from 'typescript';
import {
  validateHTASyntax, validateHTARuntime, validateHTA, compatCode,
  getHTACompatibility, validateHTAElement, issuesOf, IEDocumentMode
} from '../compatibility';

const parse = (code: string) =>
  ts.createSourceFile('test.js', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);

const report = (code: string, mode: IEDocumentMode) =>
  issuesOf(validateHTA(parse(code), mode)).map(d => ({ code: d.code, message: d.message }));

suite('HTA compatibility diagnostics', () => {
  test('compatibility profile follows the document mode', () => {
    assert.deepStrictEqual(getHTACompatibility(9), { allowLetConst: false, allowHTAApplication: true });
    assert.deepStrictEqual(getHTACompatibility(10), { allowLetConst: false, allowHTAApplication: false });
    assert.deepStrictEqual(getHTACompatibility(11), { allowLetConst: true, allowHTAApplication: false });
  });

  test('ES5 code with IE9+ API is clean in IE9 mode', () => {
    assert.deepStrictEqual(report('var x = []; document.addEventListener("click", function () {});', 9), []);
  });

  test('let/const are allowed in IE11 and flagged in IE10 or lower', () => {
    assert.deepStrictEqual(report('let x = []; const y = 1;', 11), []);
    assert.deepStrictEqual(report('let x = []; const y = 1;', 10), [
      { code: 'HTA008', message: 'let/const declarations are not supported in IE10 HTA mode.' },
      { code: 'HTA008', message: 'let/const declarations are not supported in IE10 HTA mode.' }
    ]);
  });

  test('ES2015 syntax is flagged in IE11 with HTA codes', () => {
    assert.deepStrictEqual(report('var f = x => x;', 11), [
      { code: 'HTA001', message: 'Arrow functions are not supported in IE11 HTA mode.' }
    ]);
  });

  test('runtime APIs unsupported by IE11 are flagged even with ES5 syntax', () => {
    assert.deepStrictEqual(report('var m = new Map(); var a = Array.from([]);', 11), [
      { code: 'HTA016', message: 'Map is not supported in IE11 HTA mode.' },
      { code: 'HTA025', message: 'Array.from is not supported in IE11 HTA mode.' }
    ]);
  });

  test('IE9+ APIs are flagged only in IE8 and lower modes', () => {
    assert.deepStrictEqual(report('document.addEventListener("click", fn);', 8), [
      { code: 'HTA043', message: 'addEventListener is not supported in IE8 HTA mode.' }
    ]);
    assert.deepStrictEqual(report('document.addEventListener("click", fn);', 9), []);
  });

  test('locally declared names are not mistaken for unsupported globals', () => {
    assert.deepStrictEqual(report('function Map() {} var m = new Map();', 11), []);
  });

  test('HTA:APPLICATION is warned about in IE10+ only', () => {
    assert.strictEqual(validateHTAElement('HTA:APPLICATION', 9), undefined);
    assert.strictEqual(
      validateHTAElement('hta:application', 10),
      '<HTA:APPLICATION> has no effect in IE10 or newer document modes.'
    );
    assert.strictEqual(validateHTAElement('div', 11), undefined);
  });

  test('diagnostics carry TS category, custom code and source range', () => {
    const src = parse('var f = () => 1;');
    const [d] = validateHTASyntax(src, 11);
    assert.strictEqual(d.category, ts.DiagnosticCategory.Error);
    assert.strictEqual(d.code, 90001);
    assert.strictEqual(src.text.slice(d.start, d.start! + d.length!), '() => 1');
    assert.strictEqual(compatCode(d), 'HTA001');
    assert.strictEqual(issuesOf([d])[0].severity, 'error');
  });
});
