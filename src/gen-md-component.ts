import { escapeText } from 'entities';
import { Renderer as MarkedRenderer, parse } from 'marked';
import { RewritingStream } from 'parse5-html-rewriting-stream';
import type { StartTag } from 'parse5-sax-parser';
import { extname, join } from 'path';
import { Writable } from 'stream';
import mdTemplate from './gen-md-component.template?raw';
import { createImport } from './import';
import { createReplacer } from './replace';
import type { MergedTagLibs } from './tag-libraries';
import { watchManager } from './watch-manager';

const replaceTemplatePlaceholders = createReplacer([
  '/* SELECTOR */',
  '/* FILE-IMPORTS */',
  '/* COMPONENT-IMPORTS */',
  '/* CLASS-CONTENT */',
  "'<!-- TEMPLATE -->'"
]);

type CustomMarkedRenderer = {
  new (config: {
    addAngularImport: (importInfo: ImportInfo) => void;
    useAngularSyntax: (rawAngular: string) => string;
    addAngularField: (value: any) => string;
  }): MarkedRenderer;
};

class WritableBuffer extends Writable {
  #buffer: Buffer[] = [];
  override _writev(
    chunks: Array<{ chunk: any; encoding: BufferEncoding }>,
    callback: (error?: Error | null) => void
  ): void {
    for (const { chunk, encoding } of chunks) {
      if (typeof chunk === 'string') {
        this.#buffer.push(Buffer.from(chunk, encoding));
      } else if (Buffer.isBuffer(chunk)) {
        this.#buffer.push(chunk);
      } else {
        throw new Error(`Unsupported chunk type: ${typeof chunk}`);
      }
    }
    callback();
  }
  override toString(): string {
    const fullBuffer = Buffer.concat(this.#buffer);
    this.#buffer = [fullBuffer];
    return fullBuffer.toString('utf-8');
  }
}

type ImportInfo = {
  importName?: string;
  importFile: string;
  library?: string;
};
export const routerLinkImport: ImportInfo = {
  importName: 'RouterLink',
  importFile: '@angular/router'
};
export const routerOutletImport: ImportInfo = {
  importName: 'RouterOutlet',
  importFile: '@angular/router'
};

const externalLinkRegExp = /^https?:/i;
const transformLocalLinks = (node: StartTag) => {
  const hrefAttr = node.attrs.find((attr) => attr.name === 'href');
  const href = hrefAttr?.value;
  const convertToRouterLink = href && !externalLinkRegExp.test(href);
  if (convertToRouterLink) {
    hrefAttr.name = 'routerLink';
    const fragmentIndex = href.indexOf('#');
    if (fragmentIndex >= 0) {
      hrefAttr.value = href.slice(0, fragmentIndex);
      node.attrs.push({ name: 'fragment', value: href.slice(fragmentIndex + 1) });
    }
  }
  return convertToRouterLink;
};

const forbiddenAttrName = /^(?:[*[(]|on)/i;
const angularCharsToEscape = /{{|}}|[{}@]/g;
const replacementMap = {
  // we cannot use &lbrace;&lbrace; and &rbrace;&rbrace; for {{ and }}
  // cf https://github.com/angular/angular/issues/62174
  '{{': '{{"{{"}}',
  '}}': '{{"}}"}}',
  '{': '&lbrace;',
  '}': '&rbrace;',
  '@': '&commat;'
};
const replaceWithCharCode = (char: string) => replacementMap[char as keyof typeof replacementMap];
const rewriteText = (text: string) => escapeText(text).replace(angularCharsToEscape, replaceWithCharCode);

export const generateComponent = (
  content: string,
  route: string,
  sourceFolder: string,
  localFolder: string,
  tagImports: MergedTagLibs,
  hasChildren: boolean,
  CustomRenderer?: CustomMarkedRenderer
) => {
  const angularImports = new Set<ImportInfo>();
  const angularFields = new Map<string, string>();
  const addAngularImport = (importInfo: ImportInfo) => {
    angularImports.add(importInfo);
  };
  const angularSyntaxMap = new Map<string, string>();
  const useAngularSyntax = (rawAngular: string): string => {
    const key = crypto.randomUUID();
    angularSyntaxMap.set(key, rawAngular);
    return `<!--${key}-->`;
  };
  const addAngularField = (value: any) => {
    const strValue = JSON.stringify(value);
    let fieldName = angularFields.get(strValue);
    if (!fieldName) {
      fieldName = `f${angularFields.size + 1}`;
      angularFields.set(strValue, fieldName);
    }
    return fieldName;
  };
  const renderer = CustomRenderer
    ? new CustomRenderer({
        addAngularImport,
        useAngularSyntax,
        addAngularField
      })
    : new MarkedRenderer();
  const usedTags = new Set<string>(['#document-fragment']);
  const rewriteHtml = (html: string) => {
    const rewriter = new RewritingStream();
    rewriter.on('text', (node) => {
      rewriter.emitRaw(rewriteText(node.text));
    });
    rewriter.on('comment', (node) => {
      const code = angularSyntaxMap.get(node.text);
      if (code) {
        rewriter.emitRaw(code);
      } else {
        rewriter.emitComment(node);
      }
    });
    rewriter.on('startTag', (node) => {
      const nodeName = node.tagName;
      const isCustomElement = nodeName.includes('-');
      // TODO: do better sanitization of attributes
      for (const attr of node.attrs) {
        if (forbiddenAttrName.test(attr.name)) {
          throw new Error(`Attribute ${attr.name} is not allowed on <${nodeName}> element in route '${route}'.`);
        }
        if (isCustomElement || attr.value.includes('{{')) {
          attr.name = `[${isCustomElement ? '' : 'attr.'}${attr.name}]`;
          attr.value = addAngularField(attr.value);
        }
      }
      if (nodeName === 'a') {
        const isRouterLink = transformLocalLinks(node);
        if (isRouterLink) {
          angularImports.add(routerLinkImport);
        }
      } else if (nodeName === 'source' && node.attrs.some((attr) => attr.name === 'md-code')) {
        const src = node.attrs.find((attr) => attr.name === 'src')?.value;
        if (!src) {
          throw new Error(`Missing 'src' attribute on <source md-code> element in route '${route}'.`);
        }
        const file = watchManager.readFileSync(join(sourceFolder, src));
        const lang = extname(src).substring(1);
        const html = renderer.code({ type: 'code', text: file, lang, raw: file });
        rewriter.emitRaw(rewriteHtml(html).toString());
        return;
      } else if (!usedTags.has(nodeName)) {
        usedTags.add(nodeName);
        const tagInfo = tagImports.get(nodeName);
        if (tagInfo) {
          angularImports.add(tagInfo);
        } else if (hasChildren && nodeName === 'router-outlet') {
          angularImports.add(routerOutletImport);
        } else if (isCustomElement) {
          throw new Error(`Unknown '<${nodeName}>' element in route '${route}'.`);
        }
      }
      rewriter.emitStartTag(node);
    });
    const outputBuffer = new WritableBuffer();
    rewriter.pipe(outputBuffer);
    rewriter.write(html);
    return outputBuffer;
  };
  const outputBuffer = rewriteHtml(parse(content, { renderer, async: false }));
  if (hasChildren && !angularImports.has(routerOutletImport)) {
    angularImports.add(routerOutletImport);
    outputBuffer.write('\n<router-outlet />\n');
  }
  let fileImports = '';
  let componentImports = '';
  let counter = 0;
  for (const importInfo of angularImports.values()) {
    const localImportName = `import${counter++}`;
    fileImports += createImport(localImportName, localFolder, importInfo.library, importInfo);
    componentImports += `${localImportName}, `;
  }
  return replaceTemplatePlaceholders(mdTemplate, {
    '/* SELECTOR */': `selector: ${JSON.stringify(`md-route-${route.replace(/\//g, '-')}`)},`,
    '/* FILE-IMPORTS */': fileImports,
    '/* COMPONENT-IMPORTS */': componentImports,
    '/* CLASS-CONTENT */': [...angularFields.entries()]
      .map(([value, name]) => `protected readonly ${name} = ${value};`)
      .join('\n  '),
    "'<!-- TEMPLATE -->'": JSON.stringify(outputBuffer.toString())
  });
};
