import type { ErrorObject, ValidateFunction } from 'ajv';
import { validateDemoList as demoListValidator, validateTagLibrary as tagLibraryValidator } from 'virtual:validators';
import type { DemoList, TagLibrary } from './types';

const formatError = ({ instancePath, keyword, message, params, data }: ErrorObject) => {
  const location = instancePath ? `at "${instancePath}"` : 'at the root';
  if (keyword === 'additionalProperties') {
    return `${location}: unknown property "${params.additionalProperty}"`;
  }
  if (keyword === 'required') {
    return `${location}: missing required property "${params.missingProperty}"`;
  }
  if (keyword === 'type') {
    const found = data === null ? 'null' : Array.isArray(data) ? 'array' : typeof data;
    return `${location}: must be of type ${params.type} but found ${found}`;
  }
  return `${location}: ${message}`;
};

const createValidator = <T>(kind: string, validate: ValidateFunction) => {
  return (content: unknown, file: string): T => {
    if (!validate(content)) {
      const errors = (validate.errors ?? []).map((error) => `  - ${formatError(error)}`);
      throw new Error(`Invalid ${kind} in ${file}:\n${errors.join('\n')}`);
    }
    return content as T;
  };
};

export const validateTagLibrary = createValidator<TagLibrary>('tag library', tagLibraryValidator);
export const validateDemoList = createValidator<DemoList>('demo list', demoListValidator);

export const parseJson = (text: string, file: string): unknown => {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`Unable to parse ${file} as JSON: ${(error as Error).message}`, { cause: error });
  }
};
