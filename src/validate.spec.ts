import { describe, expect, it } from 'vitest';
import { parseJson, validateDemoList, validateTagLibrary } from './validate';

describe('validate', () => {
  it('accepts valid content', () => {
    expect(validateTagLibrary([{ tag: 'a', importFile: './a' }], 'f.json')).toHaveLength(1);
    expect(validateDemoList([{ title: 't', tag: 'a', importFile: './a', componentName: 'A' }], 'd.json')).toHaveLength(
      1
    );
  });

  it('allows extra properties', () => {
    const item = { title: 't', tag: 'a', importFile: './a', componentName: 'A', extra: 1 };
    expect(validateDemoList([item], 'd.json')).toHaveLength(1);
  });

  it('reports every problem in a tag library', () => {
    expect(() => validateTagLibrary([{ tag: 'a' }, { tag: 1, importFile: 'x' }, 3], 'f.json')).toThrow(
      /Invalid tag library in f\.json:\n {2}- at "\/0": missing required property "importFile"\n {2}- at "\/1\/tag": must be of type string but found number\n {2}- at "\/2": must be of type object but found number/
    );
  });

  it('reports a non-array demo list and missing demo properties', () => {
    expect(() => validateDemoList({}, 'd.json')).toThrow('at the root: must be of type array but found object');
    const call = () => validateDemoList([{ tag: 'a', importFile: 'x' }], 'd.json');
    expect(call).toThrow('missing required property "title"');
    expect(call).toThrow('missing required property "componentName"');
  });

  it('reports JSON syntax errors with the file name', () => {
    expect(() => parseJson('{', 'bad.json')).toThrow(/Unable to parse bad\.json as JSON/);
  });
});
