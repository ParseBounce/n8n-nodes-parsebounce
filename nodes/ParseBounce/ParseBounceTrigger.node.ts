import { createHmac, timingSafeEqual } from 'crypto';
import type {
	IDataObject,
	IHookFunctions,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
} from 'n8n-workflow';
import { NodeConnectionTypes } from 'n8n-workflow';
import { apiRequest, projectField, projectPath, searchProjects } from './api';

/** Requests with an older signature are refused, so a copied one cannot be sent again later */
const MAX_AGE_SECONDS = 300;

interface Webhook {
	id: string;
	url: string;
	events: string[];
	enabled: boolean;
}

const getProjectId = (context: IHookFunctions) =>
	context.getNodeParameter('projectId', undefined, { extractValue: true }) as string;

function forget(data: IDataObject) {
	delete data.webhookId;
	delete data.secret;
}

export class ParseBounceTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'ParseBounce Trigger',
		name: 'parseBounceTrigger',
		icon: {
			light: 'file:../../icons/parsebounce.svg',
			dark: 'file:../../icons/parsebounce.dark.svg',
		},
		group: ['trigger'],
		version: [1],
		subtitle: '={{$parameter["events"].join(", ")}}',
		description: 'Starts the workflow when an email bounces, gets a complaint or has another event',
		defaults: { name: 'ParseBounce Trigger' },
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'parseBounceApi', required: true }],
		webhooks: [
			{ name: 'default', httpMethod: 'POST', responseMode: 'onReceived', path: 'webhook' },
		],
		properties: [
			projectField,
			{
				displayName: 'Events',
				name: 'events',
				type: 'multiOptions',
				required: true,
				default: ['bounce', 'complaint'],
				description:
					'The events that start the workflow. The Free plan includes bounces and complaints, paid plans include all events.',
				options: [
					{ name: 'Bounce', value: 'bounce', description: 'A message could not be delivered' },
					{ name: 'Click', value: 'click', description: 'The recipient clicked a link' },
					{ name: 'Complaint', value: 'complaint', description: 'The recipient marked it as spam' },
					{ name: 'Deferred', value: 'deferred', description: 'Delivery is delayed' },
					{ name: 'Delivery', value: 'delivery', description: 'The receiving server accepted it' },
					{ name: 'Open', value: 'open', description: 'The recipient opened it' },
					{ name: 'Reject', value: 'reject', description: 'The provider refused to send it' },
					{ name: 'Send', value: 'send', description: 'The provider accepted it for sending' },
					{ name: 'Unsubscribe', value: 'unsubscribe', description: 'The recipient unsubscribed' },
				],
			},
		],
	};

	methods = { listSearch: { searchProjects } };

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const data = this.getWorkflowStaticData('node');
				const url = this.getNodeWebhookUrl('default');
				const events = this.getNodeParameter('events') as string[];
				const path = projectPath(getProjectId(this), '/webhooks');

				const { webhooks } = (await apiRequest.call(this, 'GET', path)) as unknown as {
					webhooks: Webhook[];
				};
				const existing = webhooks.find((webhook) => webhook.url === url);
				if (!existing) {
					forget(data);
					return false;
				}

				const upToDate =
					existing.enabled &&
					existing.id === data.webhookId &&
					Boolean(data.secret) &&
					existing.events.length === events.length &&
					events.every((event) => existing.events.includes(event));
				if (upToDate) return true;

				// Other events, turned off, or its secret is lost: replace it
				await apiRequest.call(this, 'DELETE', `${path}/${existing.id}`);
				forget(data);
				return false;
			},

			async create(this: IHookFunctions): Promise<boolean> {
				const webhook = (await apiRequest.call(
					this,
					'POST',
					projectPath(getProjectId(this), '/webhooks'),
					{
						body: {
							url: this.getNodeWebhookUrl('default') as string,
							events: this.getNodeParameter('events') as string[],
						},
					},
				)) as IDataObject;

				const data = this.getWorkflowStaticData('node');
				data.webhookId = webhook.id;
				data.secret = webhook.secret;
				return true;
			},

			async delete(this: IHookFunctions): Promise<boolean> {
				const data = this.getWorkflowStaticData('node');
				if (data.webhookId === undefined) return true;

				const path = projectPath(getProjectId(this), `/webhooks/${data.webhookId as string}`);
				try {
					await apiRequest.call(this, 'DELETE', path);
				} catch (error) {
					// 404: somebody already deleted it in ParseBounce
					if (String((error as { httpCode?: string }).httpCode) !== '404') return false;
				}
				forget(data);
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		if (!hasValidSignature(this)) {
			this.getResponseObject().status(401).json({ message: 'Invalid signature' });
			return { noWebhookResponse: true };
		}
		return { workflowData: [this.helpers.returnJsonArray(this.getBodyData())] };
	}
}

/** The signature is `sha256=` and HMAC-SHA256 of `timestamp.body` with the secret of the webhook */
function hasValidSignature(context: IWebhookFunctions): boolean {
	const { secret } = context.getWorkflowStaticData('node');
	const headers = context.getHeaderData();
	const timestamp = headers['x-parsebounce-timestamp'];
	const signature = headers['x-parsebounce-signature'];
	const { rawBody } = context.getRequestObject();

	if (typeof secret !== 'string' || typeof timestamp !== 'string') return false;
	if (typeof signature !== 'string' || !rawBody) return false;
	// Also false when the timestamp is not a number
	if (!(Math.abs(Date.now() / 1000 - Number(timestamp)) <= MAX_AGE_SECONDS)) return false;

	const digest = createHmac('sha256', secret).update(`${timestamp}.`).update(rawBody).digest('hex');
	const expected = Buffer.from(`sha256=${digest}`);
	const received = Buffer.from(signature);
	return expected.length === received.length && timingSafeEqual(expected, received);
}
