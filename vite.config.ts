import { join } from 'path';
import { defineConfig } from 'vitest/config';
import tjs from 'typescript-json-schema';

const outputDir = join(import.meta.dirname, 'dist');

export default defineConfig({
  build: {
    emptyOutDir: true,
    ssrEmitAssets: true,
    ssr: true,
    outDir: outputDir,
    rollupOptions: {
      input: {
        'gen-demo': './src/gen-demo.ts',
        'gen-md': './src/gen-md.ts',
        'gen-entrypoints': './src/gen-entrypoints.ts'
      }
    },
    assetsDir: '.'
  },
  publicDir: './src/public',
  plugins: [
    {
      name: 'build-schemas',
      buildStart() {
        if (this.environment.mode !== 'build') {
          return;
        }
        const program = tjs.programFromConfig(join(import.meta.dirname, 'tsconfig.json'), [
          join(import.meta.dirname, 'src', 'types.ts')
        ]);
        for (const { fileName, typeName, noExtraProps = true } of [
          { fileName: 'gen-demo.schema.json', typeName: 'GenDemoOptions' },
          { fileName: 'gen-md.schema.json', typeName: 'GenMDOptions' },
          { fileName: 'gen-entrypoints.schema.json', typeName: 'GenEntryPointsOptions' },
          { fileName: 'demo-list.schema.json', typeName: 'DemoList' },
          { fileName: 'tag-library.schema.json', typeName: 'TagLibrary', noExtraProps: false }
        ]) {
          const schema = tjs.generateSchema(program, typeName, {
            noExtraProps,
            required: true
          });
          if (!schema) {
            throw new Error(`Unable to generate schema for type '${typeName}'.`);
          }
          this.emitFile({
            type: 'asset',
            fileName,
            source: JSON.stringify(schema)
          });
        }
      }
    }
  ],
  test: {
    testTimeout: 15000,
    include: ['src/**/*.spec.ts'],
    coverage: {
      include: ['src/**/*.ts'],
      exclude: ['src/templates/**', 'src/public/**', 'src/**/*.spec.ts', 'src/test/**']
    }
  }
});
