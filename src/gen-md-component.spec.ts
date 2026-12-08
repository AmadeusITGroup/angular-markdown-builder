import { join } from 'path';
import {
  ArrayLiteralExpression,
  CallExpression,
  createSourceFile,
  Identifier,
  isClassDeclaration,
  isDecorator,
  isIdentifier,
  isImportDeclaration,
  isNamedImports,
  isPropertyAssignment,
  isPropertyDeclaration,
  ObjectLiteralExpression,
  PropertyAssignment,
  ScriptTarget,
  StringLiteral
} from 'typescript';
import { afterEach, expect, test, vitest } from 'vitest';
import { generateComponent, routerLinkImport, routerOutletImport } from './gen-md-component';
import { processTagLibs } from './tag-libraries';
import customRenderer from './test/customRenderer';
import { TagLibraryRef } from './types';
import { watchManager } from './watch-manager';
import { parseTemplate } from '@angular/compiler';

const defaultTagLib: TagLibraryRef[] = ['./test/components.json'];
const codeComponentImport = {
  importName: 'CodeComponent',
  importFile: '@design-factory/df-portal-common/tags/df-portal-common-code'
};

const findPropertyValue = (obj: ObjectLiteralExpression, name: string) => {
  return (
    obj.properties.find((p) => isPropertyAssignment(p) && isIdentifier(p.name) && p.name.text === name) as
      | PropertyAssignment
      | undefined
  )?.initializer;
};

const parseTSFile = (fileContent: string) => {
  const sourceFile = createSourceFile('component.ts', fileContent, ScriptTarget.ESNext);
  const importMap = new Map<string, { importName?: string; importFile: string }>();
  sourceFile.statements.filter(isImportDeclaration).forEach(({ moduleSpecifier, importClause }) => {
    const importFile = (moduleSpecifier as StringLiteral).text;
    const namedBindings = importClause?.namedBindings;
    if (namedBindings && isNamedImports(namedBindings)) {
      for (const element of namedBindings.elements) {
        importMap.set(element.name.text, {
          importName: element.propertyName?.text ?? element.name.text,
          importFile
        });
      }
    } else if (importClause?.name && isIdentifier(importClause.name)) {
      importMap.set(importClause.name.text, { importFile });
    }
  });
  const classDeclaration = sourceFile.statements.find(isClassDeclaration)!;
  const decorator = classDeclaration.modifiers!.find(isDecorator)!;
  const decoratorArg = (decorator.expression as CallExpression).arguments[0] as ObjectLiteralExpression;
  const template = (findPropertyValue(decoratorArg, 'template')! as StringLiteral).text;
  const templateImports = (findPropertyValue(decoratorArg, 'imports')! as ArrayLiteralExpression).elements.map(
    (element) => importMap.get((element as Identifier).text)
  );
  const fieldsMap = new Map<string, string>();
  classDeclaration.members.forEach((member) => {
    if (isPropertyDeclaration(member) && isIdentifier(member.name)) {
      const name = member.name.text;
      const initializer = member.initializer;
      if (initializer) {
        fieldsMap.set(name, initializer.getText(sourceFile));
      }
    }
  });
  const parseResult = parseTemplate(template, 'component.html');
  if (parseResult.errors?.length ?? 0 > 0) {
    throw new Error(`Template parsing errors: ${parseResult.errors?.map((e) => e.msg).join(', ')}`);
  }
  return { importMap, template, templateImports, fieldsMap };
};

afterEach(() => {
  vitest.restoreAllMocks();
});

test('First level title (default renderer)', () => {
  const tagLib = processTagLibs(defaultTagLib, import.meta.dirname);
  const component = generateComponent('# title', 'my-route', '.', '.', tagLib, false);
  const outputFile = parseTSFile(component);
  expect(outputFile.template).toMatchInlineSnapshot(`"<h1>title</h1>"`);
  expect(outputFile.templateImports).toEqual([]);
});

test('Second level title (default renderer)', () => {
  const tagLib = processTagLibs(defaultTagLib, import.meta.dirname);
  const component = generateComponent('## title', 'my-route', '.', '.', tagLib, false);
  const outputFile = parseTSFile(component);
  expect(outputFile.template).toMatchInlineSnapshot(`"<h2>title</h2>"`);
  expect(outputFile.templateImports).toEqual([]);
});

test('First level title', () => {
  const tagLib = processTagLibs(defaultTagLib, import.meta.dirname);
  const component = generateComponent('# title', 'my-route', '.', '.', tagLib, false, customRenderer);
  const outputFile = parseTSFile(component);
  expect(outputFile.template).toMatchInlineSnapshot(`"<df-md-section [title]="f1"/>"`);
  expect(outputFile.fieldsMap.get('f1')).toEqual('"title"');
  expect(outputFile.templateImports).toEqual([
    {
      importName: 'MdSectionComponent',
      importFile: '@design-factory/df-portal-common/tags/df-md-section'
    }
  ]);
});

test('Second level title', () => {
  const tagLib = processTagLibs(defaultTagLib, import.meta.dirname);
  const component = generateComponent('## title', 'my-route', '.', '.', tagLib, false, customRenderer);
  const outputFile = parseTSFile(component);
  expect(outputFile.template).toMatchInlineSnapshot(`"<h3>title</h3>"`);
  expect(outputFile.templateImports).toEqual([]);
});

test('Table', () => {
  const tagLib = processTagLibs(defaultTagLib, import.meta.dirname);
  const component = generateComponent(
    `
| A | B  |
| --| -- |
| a | b  |
| c | d  |
`,
    'my-route',
    '.',
    '.',
    tagLib,
    false,
    customRenderer
  );
  const outputFile = parseTSFile(component);
  expect(outputFile.template).toMatchInlineSnapshot(`
    "<table class="table">
    <thead>
    <tr>
    <th>A</th>
    <th>B</th>
    </tr>
    </thead>
    <tbody><tr>
    <td>a</td>
    <td>b</td>
    </tr>
    <tr>
    <td>c</td>
    <td>d</td>
    </tr>
    </tbody></table>"
  `);
  expect(outputFile.templateImports).toEqual([]);
});

test('Internal link', () => {
  const tagLib = processTagLibs(defaultTagLib, import.meta.dirname);
  const component = generateComponent('[link text](my-link)', 'my-route', '.', '.', tagLib, false, customRenderer);
  const outputFile = parseTSFile(component);
  expect(outputFile.template).toMatchInlineSnapshot(`"<div class="mb-4"><a routerLink="my-link">link text</a></div>"`);
  expect(outputFile.templateImports).toEqual([routerLinkImport]);
});

test('Internal link with fragment', () => {
  const tagLib = processTagLibs(defaultTagLib, import.meta.dirname);
  const component = generateComponent(
    '[link text](my-link#fragment)',
    'my-route',
    '.',
    '.',
    tagLib,
    false,
    customRenderer
  );
  const outputFile = parseTSFile(component);
  expect(outputFile.template).toMatchInlineSnapshot(
    `"<div class="mb-4"><a routerLink="my-link" fragment="fragment">link text</a></div>"`
  );
  expect(outputFile.templateImports).toEqual([routerLinkImport]);
});

test('External link', () => {
  const tagLib = processTagLibs(defaultTagLib, import.meta.dirname);
  const component = generateComponent(
    '[link text](https://example.com)',
    'my-route',
    '.',
    '.',
    tagLib,
    false,
    customRenderer
  );
  const outputFile = parseTSFile(component);
  expect(outputFile.template).toMatchInlineSnapshot(
    `"<div class="mb-4"><a href="https://example.com">link text</a></div>"`
  );
  expect(outputFile.templateImports).toEqual([]);
});

test('Inline code (default renderer)', () => {
  const tagLib = processTagLibs(defaultTagLib, import.meta.dirname);
  const component = generateComponent(
    '```typescript\nconsole.log("hello")\n```\n',
    'my-route',
    '.',
    '.',
    tagLib,
    false
  );
  const outputFile = parseTSFile(component);
  expect(outputFile.template).toMatchInlineSnapshot(
    `
    "<pre><code class="language-typescript">console.log("hello")
    </code></pre>"
  `
  );
  expect(outputFile.templateImports).toEqual([]);
});

test('Inline code', () => {
  const tagLib = processTagLibs(defaultTagLib, import.meta.dirname);
  const component = generateComponent(
    '```typescript\nconsole.log("hello")\n```\n',
    'my-route',
    '.',
    '.',
    tagLib,
    false,
    customRenderer
  );
  const outputFile = parseTSFile(component);
  expect(outputFile.template).toMatchInlineSnapshot(`"<df-portal-common-code [code]="f1" [language]="f2"/>"`);
  expect(outputFile.fieldsMap.get('f1')).toEqual('"console.log(\\"hello\\")"');
  expect(outputFile.fieldsMap.get('f2')).toEqual('"typescript"');
  expect(outputFile.templateImports).toEqual([codeComponentImport]);
});

test('External code (default renderer)', () => {
  const tagLib = processTagLibs(defaultTagLib, import.meta.dirname);
  const readFileSyncSpy = vitest.spyOn(watchManager, 'readFileSync');
  readFileSyncSpy.mockReturnValue('console.log("hello")');
  const component = generateComponent(
    '<source md-code src="../../my-path/file.ts">',
    'my-route',
    join(import.meta.dirname, 'pages', 'my-route'),
    '.',
    tagLib,
    false
  );
  expect(readFileSyncSpy).toHaveBeenCalledWith(join(import.meta.dirname, 'my-path', 'file.ts'));
  expect(readFileSyncSpy).toHaveBeenCalledTimes(1);
  const outputFile = parseTSFile(component);
  expect(outputFile.template).toMatchInlineSnapshot(
    `
    "<pre><code class="language-ts">console.log("hello")
    </code></pre>"
  `
  );
  expect(outputFile.templateImports).toEqual([]);
});

test('External code', () => {
  const tagLib = processTagLibs(defaultTagLib, import.meta.dirname);
  const readFileSyncSpy = vitest.spyOn(watchManager, 'readFileSync');
  readFileSyncSpy.mockReturnValue('console.log("hello")');
  const component = generateComponent(
    '<source md-code src="../../my-path/file.ts">',
    'my-route',
    join(import.meta.dirname, 'pages', 'my-route'),
    '.',
    tagLib,
    false,
    customRenderer
  );
  expect(readFileSyncSpy).toHaveBeenCalledWith(join(import.meta.dirname, 'my-path', 'file.ts'));
  expect(readFileSyncSpy).toHaveBeenCalledTimes(1);
  const outputFile = parseTSFile(component);
  expect(outputFile.template).toMatchInlineSnapshot(`"<df-portal-common-code [code]="f1" [language]="f2"/>"`);
  expect(outputFile.fieldsMap.get('f1')).toEqual('"console.log(\\"hello\\")"');
  expect(outputFile.fieldsMap.get('f2')).toEqual('"ts"');
  expect(outputFile.templateImports).toEqual([codeComponentImport]);
});

test('Escape Angular syntax (interpolation)', () => {
  const tagLib = processTagLibs(defaultTagLib, import.meta.dirname);
  const component = generateComponent('<div>{{1}}</div>', 'my-route', '.', '.', tagLib, false, customRenderer);
  const outputFile = parseTSFile(component);
  expect(outputFile.template).toMatchInlineSnapshot(`"<div>{{"{{"}}1{{"}}"}}</div>"`);
  expect(outputFile.templateImports).toEqual([]);
});

test('Escape Angular syntax (if)', () => {
  const tagLib = processTagLibs(defaultTagLib, import.meta.dirname);
  const component = generateComponent(
    '@if (condition) {\n ok \n}',
    'my-route',
    '.',
    '.',
    tagLib,
    false,
    customRenderer
  );
  const outputFile = parseTSFile(component);
  expect(outputFile.template).toMatchInlineSnapshot(`
    "<div class="mb-4">&commat;if (condition) &lbrace;
     ok 
    &rbrace;</div>"
  `);
  expect(outputFile.templateImports).toEqual([]);
});

test('Escape Angular syntax (attribute binding)', () => {
  const tagLib = processTagLibs(defaultTagLib, import.meta.dirname);
  const component = generateComponent(
    '<a href="link{{something}}">ok</a>',
    'my-route',
    '.',
    '.',
    tagLib,
    false,
    customRenderer
  );
  const outputFile = parseTSFile(component);
  expect(outputFile.template).toMatchInlineSnapshot(`"<div class="mb-4"><a [attr.href]="f1">ok</a></div>"`);
  expect(outputFile.fieldsMap.get('f1')).toEqual('"link{{something}}"');
  expect(outputFile.templateImports).toEqual([]);
});

test('Unknown custom element throws error', () => {
  const tagLib = processTagLibs(defaultTagLib, import.meta.dirname);
  expect(() =>
    generateComponent('<unknown-element></unknown-element>', 'my-route', '.', '.', tagLib, false, customRenderer)
  ).toThrowError("Unknown '<unknown-element>' element in route 'my-route'.");
});

test('Forbidden attribute throws error', () => {
  const tagLib = processTagLibs(defaultTagLib, import.meta.dirname);
  expect(() =>
    generateComponent('<div (click)="console.log(1)"></div>', 'my-route', '.', '.', tagLib, false, customRenderer)
  ).toThrowError("Attribute (click) is not allowed on <div> element in route 'my-route'.");
});

test('Missing src on source md-code throws error', () => {
  const tagLib = processTagLibs(defaultTagLib, import.meta.dirname);
  expect(() => generateComponent('<source md-code>', 'my-route', '.', '.', tagLib, false, customRenderer)).toThrowError(
    "Missing 'src' attribute on <source md-code> element in route 'my-route'."
  );
});

test('Router outlet is not allowed when hasChildren is false', () => {
  const tagLib = processTagLibs(defaultTagLib, import.meta.dirname);
  expect(() =>
    generateComponent('<router-outlet />', 'my-route', '.', '.', tagLib, false, customRenderer)
  ).toThrowError("Unknown '<router-outlet>' element in route 'my-route'.");
});

test('Router outlet can be added when hasChildren is true', () => {
  const tagLib = processTagLibs(defaultTagLib, import.meta.dirname);
  const component = generateComponent(
    'Before\n\n<router-outlet />\n\nAfter',
    'my-route',
    '.',
    '.',
    tagLib,
    true,
    customRenderer
  );
  const outputFile = parseTSFile(component);
  expect(outputFile.template).toMatchInlineSnapshot(
    `"<div class="mb-4">Before</div><router-outlet/><div class="mb-4">After</div>"`
  );
  expect(outputFile.templateImports).toEqual([routerOutletImport]);
});

test('Router outlet is added automatically when hasChildren is true', () => {
  const tagLib = processTagLibs(defaultTagLib, import.meta.dirname);
  const component = generateComponent('Some content', 'my-route', '.', '.', tagLib, true, customRenderer);
  const outputFile = parseTSFile(component);
  expect(outputFile.template).toMatchInlineSnapshot(`
    "<div class="mb-4">Some content</div>
    <router-outlet />
    "
  `);
  expect(outputFile.templateImports).toEqual([routerOutletImport]);
});

test('Custom tag library (relative path)', () => {
  const tagLib = processTagLibs(defaultTagLib, import.meta.dirname);
  tagLib.set('my-custom-tag', {
    tag: 'my-custom-tag',
    importName: 'DfCustomTagComponent',
    importFile: './df-custom-tag',
    library: './my-src/my-tag-lib/components.json'
  });
  const component = generateComponent(
    '<my-custom-tag></my-custom-tag>',
    'my-route',
    '.',
    '.',
    tagLib,
    false,
    customRenderer
  );
  const outputFile = parseTSFile(component);
  expect(outputFile.template).toMatchInlineSnapshot(`"<my-custom-tag></my-custom-tag>"`);
  expect(outputFile.templateImports).toEqual([
    {
      importName: 'DfCustomTagComponent',
      importFile: 'my-src/my-tag-lib/df-custom-tag'
    }
  ]);
});

test('Code example containing double quote followed by //', () => {
  const tagLib = processTagLibs(defaultTagLib, import.meta.dirname);
  const markdown = `\`\`\`angular-html
<a
  dfIconButton
  appearance="text"
  variant="neutral"
  href="https://www.google.com/"
  aria-label="Google"
  target="_blank"
  class="fa-brands fa-google"
></a>
\`\`\``;
  const component = generateComponent(markdown, 'my-route', '.', '.', tagLib, false, customRenderer);
  const outputFile = parseTSFile(component);
  expect(outputFile.template).toMatchInlineSnapshot(`"<df-portal-common-code [code]="f1" [language]="f2"/>"`);
  expect(outputFile.fieldsMap.get('f1')).toMatchInlineSnapshot(
    `""<a\\n  dfIconButton\\n  appearance=\\"text\\"\\n  variant=\\"neutral\\"\\n  href=\\"https://www.google.com/\\"\\n  aria-label=\\"Google\\"\\n  target=\\"_blank\\"\\n  class=\\"fa-brands fa-google\\"\\n></a>""`
  );
  expect(outputFile.fieldsMap.get('f2')).toEqual('"angular-html"');
});

test('Markdown containing "$" replacement patterns is kept as is', () => {
  const tagLib = processTagLibs(defaultTagLib, import.meta.dirname);
  const component = generateComponent("Use $& and $$ and $' and $`", 'my-route', '.', '.', tagLib, false);
  const outputFile = parseTSFile(component);
  expect(outputFile.template).toBe("<p>Use $&amp; and $$ and $' and $`</p>");
});

test('Placeholders found in the route or in the markdown are not replaced', () => {
  const tagLib = processTagLibs(defaultTagLib, import.meta.dirname);
  const markdown = '`/* SELECTOR */` and `/* CLASS-CONTENT */` and `/* COMPONENT-IMPORTS */`';
  const component = generateComponent(markdown, '/* FILE-IMPORTS */', '.', '.', tagLib, false);
  const outputFile = parseTSFile(component);
  expect(outputFile.template).toBe(
    '<p><code>/* SELECTOR */</code> and <code>/* CLASS-CONTENT */</code> and <code>/* COMPONENT-IMPORTS */</code></p>'
  );
  expect(component).toContain('selector: "md-route--* FILE-IMPORTS *-"');
  expect(component.match(/\/\* FILE-IMPORTS \*\//g)).toBeNull();
});
