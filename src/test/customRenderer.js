// @ts-check
import { escapeAttribute } from 'entities';
import { Renderer } from 'marked';

const customElementRegExp = /^<\w+-\w/;

export const codeComponentImport = {
  importName: 'CodeComponent',
  importFile: '@design-factory/df-portal-common/tags/df-portal-common-code'
};

export default class DFCustomRenderer extends Renderer {
  /** @type {(importInfo: { importName: string; importFile: string }) => void } */
  addAngularImport;
  /** @type {(syntax: string) => string} */
  useAngularSyntax;
  /** @type {(value: any) => string} */
  addAngularField;

  /**
   * @param {{
   *   addAngularImport: (importInfo: { importName: string; importFile: string }) => void,
   *   useAngularSyntax: (syntax: string) => string,
   *   addAngularField: (value: any) => string
   * }} config
   */
  constructor({ addAngularImport, useAngularSyntax, addAngularField }) {
    super();
    this.addAngularImport = addAngularImport;
    this.useAngularSyntax = useAngularSyntax;
    this.addAngularField = addAngularField;
  }

  /**
   * @override
   * @param {import("marked").Tokens.Heading} token
   * @returns {string}
   */
  heading(token) {
    if (token.depth === 1) {
      return `<df-md-section title="${escapeAttribute(token.text)}"/>`;
    }
    return super.heading({ ...token, depth: token.depth + 1 });
  }

  /**
   * @override
   * @param {import("marked").Tokens.Paragraph} token
   * @returns {string}
   */
  paragraph(token) {
    const htmlContent = this.parser.parseInline(token.tokens);
    // consider custom elements as block elements, they should not be wrapped in a <div>
    if (token.tokens[0]?.type === 'html' && customElementRegExp.test(token.tokens[0].text)) {
      return htmlContent;
    } else {
      return `<div class="mb-4">${htmlContent}</div>`;
    }
  }

  /**
   * @override
   * @param {import("marked").Tokens.Code} token
   * @returns {string}
   */
  code(token) {
    const lang = token.lang;
    if (lang) {
      this.addAngularImport(codeComponentImport);
      return this.useAngularSyntax(
        `<df-portal-common-code [code]="${this.addAngularField(token.text)}" [language]="${this.addAngularField(lang)}"/>`
      );
    }
    return super.code(token);
  }

  /**
   * @override
   * @param {import("marked").Tokens.Table} token
   * @returns {string}
   */
  table(token) {
    const tableContent = super.table(token);
    return tableContent.replace(/^<table>/, `<table class="table">`);
  }
}
