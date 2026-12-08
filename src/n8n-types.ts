/**
 * Minimal self-contained TypeScript interfaces compatible with `n8n-workflow`.
 * Allows zero-dependency compilation while remaining 100% structurally compatible
 * with n8n's community node loader (`ICredentialType`, `INodeType`, `IExecuteFunctions`).
 */

export type GenericValue = string | object | number | boolean | undefined | null;

export interface IDataObject {
  [key: string]: GenericValue | IDataObject | GenericValue[] | IDataObject[];
}

export interface IBinaryData {
  data: string;
  mimeType: string;
  fileName?: string;
  [key: string]: unknown;
}

export interface IBinaryKeyData {
  [key: string]: IBinaryData;
}

export interface INodeExecutionData {
  json: IDataObject;
  binary?: IBinaryKeyData;
  pairedItem?: unknown;
  error?: unknown;
}

export type NodePropertyTypes =
  | 'boolean'
  | 'collection'
  | 'color'
  | 'dateTime'
  | 'fixedCollection'
  | 'hidden'
  | 'json'
  | 'multiOptions'
  | 'notice'
  | 'number'
  | 'options'
  | 'resourceLocator'
  | 'string';

export interface INodePropertyTypeOptions {
  password?: boolean;
  rows?: number;
  minValue?: number;
  maxValue?: number;
  numberStepSize?: number;
  [key: string]: unknown;
}

export interface INodeProperties {
  displayName: string;
  name: string;
  type: NodePropertyTypes;
  default: unknown;
  required?: boolean;
  placeholder?: string;
  description?: string;
  typeOptions?: INodePropertyTypeOptions;
}

export interface IAuthenticateGeneric {
  type: 'generic';
  properties: {
    headers?: Record<string, string>;
    qs?: Record<string, string>;
    body?: Record<string, unknown>;
  };
}

export interface ICredentialType {
  name: string;
  displayName: string;
  documentationUrl?: string;
  properties: INodeProperties[];
  authenticate?: IAuthenticateGeneric;
}

export interface INodeCredentialDescription {
  name: string;
  required?: boolean;
}

export type NodeConnectionType = 'main';

export interface INodeTypeDescription {
  displayName: string;
  name: string;
  icon?: string;
  group: string[];
  version: number | number[];
  subtitle?: string;
  description: string;
  defaults: {
    name: string;
    color?: string;
  };
  inputs: NodeConnectionType[];
  outputs: NodeConnectionType[];
  credentials?: INodeCredentialDescription[];
  properties: INodeProperties[];
}

export interface IWorkflowMetadata {
  id?: string | number;
  name?: string;
  active?: boolean;
}

export interface INode {
  id?: string;
  name: string;
  type?: string;
  typeVersion?: number;
}

export type ICredentialDataDecryptedObject = Record<string, unknown>;

export interface IExecuteFunctions {
  getInputData(inputIndex?: number, inputName?: string): INodeExecutionData[];
  getNodeParameter(
    parameterName: string,
    itemIndex: number,
    fallbackValue?: unknown,
  ): unknown;
  getCredentials(
    type: string,
    itemIndex?: number,
  ): Promise<ICredentialDataDecryptedObject>;
  getWorkflow(): IWorkflowMetadata;
  getExecutionId(): string;
  getNode(): INode;
}

export interface INodeType {
  description: INodeTypeDescription;
  execute?(this: IExecuteFunctions): Promise<INodeExecutionData[][] | null>;
}
