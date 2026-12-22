import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class ParseBounceApi implements ICredentialType {
	name = 'parseBounceApi';

	displayName = 'ParseBounce API';

	icon: Icon = {
		light: 'file:../icons/parsebounce.svg',
		dark: 'file:../icons/parsebounce.dark.svg',
	};

	documentationUrl = 'https://parsebounce.com/docs/integrations/n8n';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			placeholder: 'e.g. pb_live_...',
			description:
				'Create it in ParseBounce under Profile > API Keys. The Free plan includes one key.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: { headers: { 'X-API-Key': '={{$credentials.apiKey}}' } },
	};

	test: ICredentialTestRequest = {
		request: { baseURL: 'https://api.parsebounce.com', url: '/projects' },
	};
}
