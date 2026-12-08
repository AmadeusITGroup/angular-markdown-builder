import { Component, input } from '@angular/core';
/* FILE-IMPORTS */

@Component({
  /* SELECTOR */
  imports: [
    /* COMPONENT-IMPORTS */
  ],
  template: `
    <h1>{{ title() }}</h1>
    <!-- TAG -->
  `
})
export class DemoTemplateComponent {
  readonly title = input('/* TITLE */');
  readonly files = [
    /* FILES */
  ];
  readonly mainImport: { name?: string; path: string; tag: string } = {
    /* MAIN-IMPORT */
  } as { name?: string; path: string; tag: string };
  readonly componentName = '/* COMPONENT-NAME */';
}
