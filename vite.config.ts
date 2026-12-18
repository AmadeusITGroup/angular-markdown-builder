import { join } from 'path';
import { defineConfig } from 'vitest/config';
import tjs from 'typescript-json-schema';
import Ajv from 'ajv';
import standaloneCode from 'ajv/dist/standalone';

const outputDir = join(import.meta.dirname, 'dist');
const virtualId = 'virtual:validators';
const resolvedVirtualId = `\0${virtualId}`;

const getValidatorsCode = () => {
  const schemas = getSchemas();
  const ajv = new Ajv({ allErrors: true, strict: false, verbose: true, code: { source: true, esm: true } });
  ajv.addSchema(schemas['demo-list.schema.json'], 'demo-list');
  ajv.addSchema(schemas['tag-library.schema.json'], 'tag-library');
  return standaloneCode(ajv, {
    validateDemoList: 'demo-list',
    validateTagLibrary: 'tag-library'
  });
};

let schemas: Record<string, object> | undefined;
const getSchemas = () => {
  if (!schemas) {
    const program = tjs.programFromConfig(join(import.meta.dirname, 'tsconfig.json'), [
      join(import.meta.dirname, 'src', 'types.ts')
    ]);
    schemas = {};
    for (const { fileName, typeName, noExtraProps = true } of [
      { fileName: 'gen-demo.schema.json', typeName: 'GenDemoOptions' },
      { fileName: 'gen-md.schema.json', typeName: 'GenMDOptions' },
      { fileName: 'gen-entrypoints.schema.json', typeName: 'GenEntryPointsOptions' },
      { fileName: 'gen-exports.schema.json', typeName: 'GenExportsOptions' },
      { fileName: 'demo-list.schema.json', typeName: 'DemoList', noExtraProps: false },
      { fileName: 'tag-library.schema.json', typeName: 'TagLibrary', noExtraProps: false }
    ]) {
      const schema = tjs.generateSchema(program, typeName, {
        noExtraProps,
        required: true
      });
      if (!schema) {
        throw new Error(`Unable to generate schema for type '${typeName}'.`);
      }
      schemas[fileName] = schema;
    }
  }
  return schemas;
};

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
        'gen-entrypoints': './src/gen-entrypoints.ts',
        'gen-exports': './src/gen-exports.ts'
      }
    },
    assetsDir: '.'
  },
  publicDir: './src/public',
  plugins: [
    {
      name: 'build-schemas',
      resolveId(id) {
        if (id === virtualId) {
          return resolvedVirtualId;
        }
      },
      load(id) {
        if (id === resolvedVirtualId) {
          return getValidatorsCode();
        }
      },
      buildStart() {
        if (this.environment.mode !== 'build') {
          return;
        }
        for (const [fileName, schema] of Object.entries(getSchemas())) {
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
