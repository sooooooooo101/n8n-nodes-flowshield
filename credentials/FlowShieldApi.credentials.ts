import type {
  IAuthenticateGeneric,
  ICredentialTestRequest,
  ICredentialType,
  Icon,
  INodeProperties,
} from 'n8n-workflow';

export class FlowShieldApi implements ICredentialType {
  name = 'flowShieldApi';
  displayName = 'FlowShield API';
  icon: Icon = {
    light: 'file:flowshield.svg',
    dark: 'file:flowshield.dark.svg',
  };
  documentationUrl = 'https://github.com/sooooooooo101/n8n-nodes-flowshield#readme';

  properties: INodeProperties[] = [
    {
      displayName: 'Base URL',
      name: 'baseUrl',
      type: 'string',
      default: 'https://flowshield-app.gajml84460.workers.dev',
      required: true,
      placeholder: 'https://flowshield-app.gajml84460.workers.dev',
      description: 'Base URL of your FlowShield ingest service',
    },
    {
      displayName: 'Ingest Token',
      name: 'ingestToken',
      type: 'string',
      typeOptions: {
        password: true,
      },
      default: '',
      required: true,
      description: 'Bearer token used to authenticate metadata-only ingest requests',
    },
  ];

  authenticate: IAuthenticateGeneric = {
    type: 'generic',
    properties: {
      headers: {
        Authorization: '=Bearer {{$credentials.ingestToken}}',
      },
    },
  };

  test: ICredentialTestRequest = {
    request: {
      baseURL: '={{$credentials.baseUrl}}',
      url: '/api/health',
      method: 'GET',
    },
  };
}
