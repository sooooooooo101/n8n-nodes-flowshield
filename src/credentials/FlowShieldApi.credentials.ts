import type {
  IAuthenticateGeneric,
  ICredentialType,
  INodeProperties,
} from '../n8n-types';

export class FlowShieldApi implements ICredentialType {
  name = 'flowShieldApi';
  displayName = 'FlowShield API';
  documentationUrl = 'https://github.com/sooooooooo101/n8n-nodes-flowshield#readme';

  properties: INodeProperties[] = [
    {
      displayName: 'Base URL',
      name: 'baseUrl',
      type: 'string',
      default: 'https://flowshield-app.gajml84460.workers.dev',
      required: true,
      placeholder: 'https://flowshield-app.gajml84460.workers.dev',
      description: 'Base URL of your FlowShield ingest service.',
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
      description: 'Bearer token used to authenticate metadata-only ingest requests.',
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
}
