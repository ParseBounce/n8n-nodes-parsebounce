import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { apiRequest, projectField, projectPath, searchProjects, searchProviders } from './api';
import { sendFields } from './send';

/** The most addresses that one check request accepts */
const CHECK_BATCH = 100;
/** The most suppressions that one page contains */
const PAGE_SIZE = 100;

interface CheckResult extends IDataObject {
	suppressed: boolean;
	hash?: string;
}

// Programmatic, because Check sends up to 100 items in one request, Remove needs two requests,
// and Get Many follows a cursor
export class ParseBounce implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'ParseBounce',
		name: 'parseBounce',
		icon: {
			light: 'file:../../icons/parsebounce.svg',
			dark: 'file:../../icons/parsebounce.dark.svg',
		},
		group: ['output'],
		version: [1],
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description:
			'Send emails, check and manage suppressed addresses and see what happened to an email',
		defaults: { name: 'ParseBounce' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'parseBounceApi', required: true }],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Email', value: 'email' },
					{ name: 'Email Address', value: 'emailAddress' },
					{ name: 'Suppression', value: 'suppression' },
				],
				default: 'suppression',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['email'] } },
				options: [
					{
						name: 'Send',
						value: 'send',
						action: 'Send an email',
						description:
							'Send through a provider connected to ParseBounce, unless the address is suppressed. Needs a paid ParseBounce plan.',
					},
				],
				default: 'send',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['emailAddress'] } },
				options: [
					{
						name: 'Get History',
						value: 'getHistory',
						action: 'Get history of an email address',
						description:
							'Retrieve the last 50 messages sent to an address and whether it is suppressed',
					},
				],
				default: 'getHistory',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['suppression'] } },
				options: [
					{
						name: 'Add',
						value: 'add',
						action: 'Add suppression',
						description: 'Stop sending to an address. Needs a paid ParseBounce plan.',
					},
					{
						name: 'Check',
						value: 'check',
						action: 'Check suppression',
						description: 'Find out whether an address bounced, complained or was blocked by hand',
					},
					{
						name: 'Get Many',
						value: 'getAll',
						action: 'Get many suppressions',
						description: 'Retrieve a list of suppressed addresses',
					},
					{
						name: 'Remove',
						value: 'remove',
						action: 'Remove suppression',
						description: 'Allow sending to an address again. Needs a paid ParseBounce plan.',
					},
				],
				default: 'check',
			},
			projectField,
			{
				displayName: 'Email',
				name: 'email',
				type: 'string',
				placeholder: 'e.g. nathan@example.com',
				default: '',
				required: true,
				displayOptions: { hide: { operation: ['getAll', 'send'] } },
				description: 'The address of the recipient',
			},
			{
				displayName: 'Return All',
				name: 'returnAll',
				type: 'boolean',
				default: false,
				displayOptions: { show: { resource: ['suppression'], operation: ['getAll'] } },
				description: 'Whether to return all results or only up to a given limit',
			},
			{
				displayName: 'Limit',
				name: 'limit',
				type: 'number',
				typeOptions: { minValue: 1 },
				default: 50,
				displayOptions: {
					show: { resource: ['suppression'], operation: ['getAll'], returnAll: [false] },
				},
				description: 'Max number of results to return',
			},
			...sendFields,
		],
	};

	methods = { listSearch: { searchProjects, searchProviders } };

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const operation = this.getNodeParameter('operation', 0) as string;
		if (operation === 'check') return [await checkAll.call(this, items.length)];

		const output: INodeExecutionData[] = [];
		for (let i = 0; i < items.length; i++) {
			try {
				const results = await runOne.call(this, operation, i);
				output.push(...results.map((json) => ({ json, pairedItem: { item: i } })));
			} catch (error) {
				output.push(failedItem(this, error as Error, i));
			}
		}
		return [output];
	}
}

/** The item for "On Error: Continue". Otherwise stops: `error` is a Node error with a clear text already */
function failedItem(context: IExecuteFunctions, error: Error, item: number): INodeExecutionData {
	if (!context.continueOnFail()) throw error;
	return { json: { error: error.message }, pairedItem: { item } };
}

const getProjectId = (context: IExecuteFunctions, i: number) =>
	context.getNodeParameter('projectId', i, undefined, { extractValue: true }) as string;

function getEmail(context: IExecuteFunctions, i: number, parameter = 'email'): string {
	const email = context.getNodeParameter(parameter, i);
	if (typeof email === 'string' && email.trim().includes('@')) return email.trim();
	throw new NodeOperationError(
		context.getNode(),
		`The email address is missing or not valid [Item ${i}]`,
		{
			itemIndex: i,
			description:
				"Set 'Email', or 'To Email' and 'From Email', to one address, for example nathan@example.com.",
		},
	);
}

/** Everything except Check */
async function runOne(
	this: IExecuteFunctions,
	operation: string,
	i: number,
): Promise<IDataObject[]> {
	const projectId = getProjectId(this, i);

	if (operation === 'getAll') return await getSuppressions.call(this, projectId, i);

	if (operation === 'send') return [await send.call(this, projectId, i)];

	const email = getEmail(this, i);
	const list = projectPath(projectId, '/suppressions');
	switch (operation) {
		case 'getHistory': {
			const path = projectPath(projectId, '/email-history');
			return [
				(await apiRequest.call(this, 'GET', path, { qs: { email }, itemIndex: i })) as IDataObject,
			];
		}
		case 'add':
			return [
				(await apiRequest.call(this, 'POST', list, {
					body: { email },
					itemIndex: i,
				})) as IDataObject,
			];
		case 'remove': {
			const found = (await apiRequest.call(this, 'GET', `${list}/check`, {
				qs: { email },
				itemIndex: i,
			})) as CheckResult;
			// Removing an address that is not there is what the user wanted anyway
			if (found.suppressed) {
				await apiRequest.call(this, 'DELETE', `${list}/${found.hash}`, { itemIndex: i });
			}
			return [{ deleted: true }];
		}
		default:
			throw new NodeOperationError(this.getNode(), `The operation "${operation}" is not known`, {
				itemIndex: i,
			});
	}
}

async function send(this: IExecuteFunctions, projectId: string, i: number): Promise<IDataObject> {
	const format = this.getNodeParameter('emailFormat', i) as string;
	const options = this.getNodeParameter('options', i) as {
		fromName?: string;
		replyTo?: string;
		trackingId?: string;
	};

	return (await apiRequest.call(this, 'POST', projectPath(projectId, '/send'), {
		body: {
			credential_id: Number(
				this.getNodeParameter('providerId', i, undefined, { extractValue: true }),
			),
			from_email: getEmail(this, i, 'fromEmail'),
			from_name: options.fromName || undefined,
			to_email: getEmail(this, i, 'toEmail'),
			subject: this.getNodeParameter('subject', i) as string,
			content_html: format === 'text' ? undefined : (this.getNodeParameter('html', i) as string),
			content_text: format === 'html' ? undefined : (this.getNodeParameter('text', i) as string),
			reply_to: options.replyTo || undefined,
			tracking_id: options.trackingId || undefined,
		},
		itemIndex: i,
	})) as IDataObject;
}

async function getSuppressions(
	this: IExecuteFunctions,
	projectId: string,
	i: number,
): Promise<IDataObject[]> {
	const returnAll = this.getNodeParameter('returnAll', i) as boolean;
	const limit = returnAll ? Infinity : (this.getNodeParameter('limit', i) as number);
	const results: IDataObject[] = [];
	let cursor: string | undefined;

	do {
		const page = (await apiRequest.call(this, 'GET', projectPath(projectId, '/suppressions'), {
			qs: {
				limit: Math.min(PAGE_SIZE, limit - results.length),
				...(cursor && { cursor }),
			},
			itemIndex: i,
		})) as { items: IDataObject[]; next_cursor?: string };
		results.push(...page.items);
		cursor = page.next_cursor;
	} while (cursor && results.length < limit);

	return results;
}

/** Checks the addresses of all items with as few requests as possible */
async function checkAll(this: IExecuteFunctions, count: number): Promise<INodeExecutionData[]> {
	const output: INodeExecutionData[] = new Array(count);
	const byProject = new Map<string, Array<{ item: number; email: string }>>();

	for (let i = 0; i < count; i++) {
		try {
			const projectId = getProjectId(this, i);
			const entries = byProject.get(projectId) ?? [];
			entries.push({ item: i, email: getEmail(this, i) });
			byProject.set(projectId, entries);
		} catch (error) {
			output[i] = failedItem(this, error as Error, i);
		}
	}

	for (const [projectId, entries] of byProject) {
		for (let start = 0; start < entries.length; start += CHECK_BATCH) {
			const batch = entries.slice(start, start + CHECK_BATCH);
			try {
				const { results } = (await apiRequest.call(
					this,
					'POST',
					projectPath(projectId, '/suppressions/check'),
					{ body: { emails: batch.map((entry) => entry.email) }, itemIndex: batch[0].item },
				)) as { results: CheckResult[] };
				batch.forEach(({ item }, n) => {
					output[item] = { json: results[n], pairedItem: { item } };
				});
			} catch (error) {
				for (const { item } of batch) output[item] = failedItem(this, error as Error, item);
			}
		}
	}
	return output;
}
