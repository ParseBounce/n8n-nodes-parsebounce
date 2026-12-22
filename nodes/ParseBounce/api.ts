import type {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	INodeListSearchResult,
	INodeProperties,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';

const BASE_URL = 'https://api.parsebounce.com';

type Context = IExecuteFunctions | IHookFunctions | ILoadOptionsFunctions;

/** What n8n throws when the API does not answer with 2xx */
interface RequestFailure {
	httpCode?: string | null;
	context?: { data?: { error?: string; code?: string } };
}

/** What to do next, by the `code` field of the answer */
const HINTS: Record<string, string> = {
	API_ACCESS_DENIED:
		'On the Free plan an API key can read data and receive bounces and complaints. Upgrade at https://parsebounce.com/dashboard/billing to change data.',
	PLAN_LIMIT:
		'Remove a webhook in ParseBounce under Settings > Webhooks, choose other events, or upgrade at https://parsebounce.com/dashboard/billing.',
	RECIPIENT_SUPPRESSED:
		'To keep the workflow running, set On Error to Continue in the node settings, or use Check before Send.',
	PROVIDER_REJECTED:
		'This is the answer of your email provider. Check that it may send from this address and that its key in ParseBounce is still valid.',
	API_LIMIT_REACHED:
		'The counter starts again next month. Paid plans have no monthly limit: https://parsebounce.com/dashboard/billing.',
};

export async function apiRequest<T = IDataObject>(
	this: Context,
	method: IHttpRequestMethods,
	path: string,
	options: { body?: IDataObject; qs?: IDataObject; itemIndex?: number } = {},
): Promise<T> {
	const { body, qs, itemIndex } = options;
	const request: IHttpRequestOptions = { method, url: `${BASE_URL}${path}`, body, qs, json: true };
	try {
		return (await this.helpers.httpRequestWithAuthentication.call(
			this,
			'parseBounceApi',
			request,
		)) as T;
	} catch (error) {
		const { httpCode, context } = error as RequestFailure;
		const answer = context?.data;
		// No answer from the API, for example no connection: n8n explains that itself
		if (!answer?.error) throw new NodeApiError(this.getNode(), error as JsonObject);

		const unauthorized = httpCode === '401';
		const message = unauthorized ? 'ParseBounce did not accept the API key' : answer.error;
		const suffix = itemIndex === undefined ? '' : ` [Item ${itemIndex}]`;
		// A new object: n8n ignores the options when it gets its own NodeApiError
		throw new NodeApiError(this.getNode(), { message, httpCode } as JsonObject, {
			message: `${message}${suffix}`,
			description: unauthorized
				? 'Check the API key in the credential and that its owner has access to the selected project.'
				: HINTS[answer.code ?? ''],
			httpCode: httpCode ?? undefined,
			itemIndex,
		});
	}
}

export const projectPath = (projectId: string, path: string) =>
	`/projects/${encodeURIComponent(projectId)}${path}`;

export const projectField: INodeProperties = {
	displayName: 'Project',
	name: 'projectId',
	type: 'resourceLocator',
	default: { mode: 'list', value: '' },
	required: true,
	description: 'The ParseBounce project to work with',
	modes: [
		{
			displayName: 'From List',
			name: 'list',
			type: 'list',
			typeOptions: { searchListMethod: 'searchProjects', searchable: true },
		},
		{
			displayName: 'By ID',
			name: 'id',
			type: 'string',
			placeholder: 'e.g. prj_5Pe9YwZVHt9BrXBp',
		},
	],
};

export async function searchProjects(
	this: ILoadOptionsFunctions,
	filter?: string,
): Promise<INodeListSearchResult> {
	const { projects } = await apiRequest.call<
		ILoadOptionsFunctions,
		[IHttpRequestMethods, string],
		Promise<IDataObject>
	>(this, 'GET', '/projects');
	const search = filter?.toLowerCase() ?? '';

	return {
		results: (projects as Array<{ project_id: string; name: string }>)
			.filter((project) => project.name.toLowerCase().includes(search))
			.map((project) => ({ name: project.name, value: project.project_id })),
	};
}

/** The providers connected to the selected project */
export async function searchProviders(
	this: ILoadOptionsFunctions,
	filter?: string,
): Promise<INodeListSearchResult> {
	const projectId = this.getCurrentNodeParameter('projectId', { extractValue: true }) as string;
	if (!projectId) return { results: [] };

	const { providers } = await apiRequest.call<
		ILoadOptionsFunctions,
		[IHttpRequestMethods, string],
		Promise<IDataObject>
	>(this, 'GET', projectPath(projectId, '/sending-providers'));
	const search = filter?.toLowerCase() ?? '';

	return {
		results: (providers as Array<{ id: number; provider: string }>)
			.map(({ id, provider }) => ({ name: `${NAMES[provider] ?? provider} (ID ${id})`, value: id }))
			.filter(({ name }) => name.toLowerCase().includes(search)),
	};
}

const NAMES: Record<string, string> = {
	ses: 'Amazon SES',
	sendgrid: 'SendGrid',
	mailgun: 'Mailgun',
	sparkpost: 'SparkPost',
	postmark: 'Postmark',
	mandrill: 'Mandrill',
	sendpulse: 'SendPulse',
	resend: 'Resend',
};
