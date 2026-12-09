/// <reference types="vite/client" />

declare module 'virtual:validators' {
  import type { ValidateFunction } from 'ajv';
  export const validateDemoList: ValidateFunction;
  export const validateTagLibrary: ValidateFunction;
}
