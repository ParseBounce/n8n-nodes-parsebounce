import type { INodeProperties } from 'n8n-workflow';

const show = (extra: Record<string, string[]> = {}) => ({
	show: { resource: ['email'], operation: ['send'], ...extra },
});

/** The parameters of Email > Send */
export const sendFields: INodeProperties[] = [
	{
		displayName: 'Provider',
		name: 'providerId',
		type: 'resourceLocator',
		default: { mode: 'list', value: '' },
		required: true,
		displayOptions: show(),
		description:
			'The provider that sends the email. Connect one in ParseBounce under Settings > Email Sending.',
		modes: [
			{
				displayName: 'From List',
				name: 'list',
				type: 'list',
				typeOptions: { searchListMethod: 'searchProviders', searchable: true },
			},
			{
				displayName: 'By ID',
				name: 'id',
				type: 'string',
				placeholder: 'e.g. 12',
				validation: [
					{
						type: 'regex',
						properties: { regex: '^[0-9]+$', errorMessage: 'The ID contains only digits' },
					},
				],
			},
		],
	},
	{
		displayName: 'From Email',
		name: 'fromEmail',
		type: 'string',
		placeholder: 'e.g. hello@yourapp.com',
		default: '',
		required: true,
		displayOptions: show(),
		description: 'The sender. Your provider must allow sending from this address.',
	},
	{
		displayName: 'To Email',
		name: 'toEmail',
		type: 'string',
		placeholder: 'e.g. nathan@example.com',
		default: '',
		required: true,
		displayOptions: show(),
		description: 'The address of one recipient',
	},
	{
		displayName: 'Subject',
		name: 'subject',
		type: 'string',
		placeholder: 'e.g. Reset your password',
		default: '',
		required: true,
		displayOptions: show(),
	},
	{
		displayName: 'Email Format',
		name: 'emailFormat',
		type: 'options',
		options: [
			{ name: 'Both', value: 'both', description: 'Send HTML with a plain text version' },
			{ name: 'HTML', value: 'html' },
			{ name: 'Text', value: 'text' },
		],
		default: 'html',
		displayOptions: show(),
	},
	{
		displayName: 'HTML',
		name: 'html',
		type: 'string',
		typeOptions: { rows: 5, editor: 'htmlEditor' },
		default: '',
		required: true,
		displayOptions: show({ emailFormat: ['html', 'both'] }),
		description: 'The content of the email as HTML',
	},
	{
		displayName: 'Text',
		name: 'text',
		type: 'string',
		typeOptions: { rows: 5 },
		default: '',
		required: true,
		displayOptions: show({ emailFormat: ['text', 'both'] }),
		description: 'The content of the email as plain text',
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: show(),
		options: [
			{
				displayName: 'From Name',
				name: 'fromName',
				type: 'string',
				placeholder: 'e.g. Nathan from YourApp',
				default: '',
				description: 'The sender name that the recipient sees',
			},
			{
				displayName: 'Reply To',
				name: 'replyTo',
				type: 'string',
				placeholder: 'e.g. support@yourapp.com',
				default: '',
				description: 'The address that receives the replies',
			},
			{
				displayName: 'Tracking ID',
				name: 'trackingId',
				type: 'string',
				placeholder: 'e.g. campaign-123',
				default: '',
				description: 'Groups emails in ParseBounce and comes back in the events of the trigger',
			},
		],
	},
];
