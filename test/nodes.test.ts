/* eslint-disable @typescript-eslint/no-explicit-any -- n8n contexts are faked with only the parts that the nodes use */
import { createHmac } from 'crypto';
import { NodeApiError } from 'n8n-workflow';
import { describe, expect, it, vi } from 'vitest';
import { ParseBounce } from '../nodes/ParseBounce/ParseBounce.node';
import { ParseBounceTrigger } from '../nodes/ParseBounce/ParseBounceTrigger.node';

type Reply = (request: { method: string; url: string; body?: any; qs?: any }) => unknown;

function context(params: Record<string, unknown>[], reply: Reply, extra: object = {}) {
	const requests: string[] = [];
	return {
		requests,
		getNode: () => ({ name: 'ParseBounce', type: 'parseBounce', typeVersion: 1 }),
		getInputData: () => params.map(() => ({ json: {} })),
		getNodeParameter: (name: string, i?: unknown) => params[typeof i === 'number' ? i : 0][name],
		continueOnFail: () => false,
		helpers: {
			returnJsonArray: (json: object) => [{ json }],
			httpRequestWithAuthentication: async (_: string, request: any) => {
				requests.push(
					`${request.method} ${request.url.replace('https://api.parsebounce.com', '')}`,
				);
				return reply(request);
			},
		},
		...extra,
	};
}
const run = async (ctx: object) => (await new ParseBounce().execute.call(ctx as any))[0];
/** What n8n throws: a NodeApiError made from the failure of axios */
const apiFailure = (status: number, data: object) =>
	new NodeApiError(
		{ name: 'ParseBounce', type: 'parseBounce' } as any,
		Object.assign(new Error(`Request failed with status code ${status}`), {
			response: { status, data },
		}) as any,
	);

describe('ParseBounce', () => {
	const check = (email: unknown, projectId = 'p1') => ({ operation: 'check', projectId, email });
	const answer: Reply = ({ body }) => ({
		results: body.emails.map((email: string) => ({ email, suppressed: email.startsWith('bad') })),
	});

	it('checks 100 addresses in one request and keeps the order of items', async () => {
		const params = Array.from({ length: 150 }, (_, i) =>
			check(`${i % 2 ? 'bad' : 'ok'}${i}@example.com`, i % 3 ? 'p1' : 'p2'),
		);
		const ctx = context(params, answer);
		const output = await run(ctx);
		expect(ctx.requests).toEqual([
			'POST /projects/p2/suppressions/check',
			'POST /projects/p1/suppressions/check',
		]);
		expect(output).toHaveLength(150);
		output.forEach((item, i) => {
			expect(item.json).toEqual({ email: params[i].email, suppressed: i % 2 === 1 });
			expect(item.pairedItem).toEqual({ item: i });
		});
	});

	it('stops on an empty address, or marks only that item when it may continue', async () => {
		const params = [check('ok@example.com'), check('')];
		await expect(run(context(params, answer))).rejects.toThrow('[Item 1]');
		const output = await run(context(params, answer, { continueOnFail: () => true }));
		expect(output[0].json.suppressed).toBe(false);
		expect(output[1].json.error).toContain('missing or not valid');
	});

	it('removes a suppression by address', async () => {
		const ctx = context(
			[{ operation: 'remove', projectId: 'p1', email: 'a@b.com' }],
			({ method }) => (method === 'GET' ? { suppressed: true, hash: 'abc' } : { deleted: true }),
		);
		expect((await run(ctx))[0].json).toEqual({ deleted: true });
		expect(ctx.requests).toEqual([
			'GET /projects/p1/suppressions/check',
			'DELETE /projects/p1/suppressions/abc',
		]);
	});

	it('sends with only the chosen content and the filled options', async () => {
		let body;
		const params = {
			operation: 'send',
			projectId: 'p1',
			providerId: '5',
			fromEmail: 'me@example.com',
			toEmail: 'a@b.com',
			subject: 'Hi',
			emailFormat: 'text',
			html: '<p>old</p>',
			text: 'Hello',
			options: { replyTo: 'help@example.com', fromName: '' },
		};
		const ctx = context([params], (request) => {
			body = JSON.parse(JSON.stringify(request.body));
			return { id: 1, status: 'sent' };
		});
		expect((await run(ctx))[0].json).toEqual({ id: 1, status: 'sent' });
		expect(ctx.requests).toEqual(['POST /projects/p1/send']);
		expect(body).toEqual({
			credential_id: 5,
			from_email: 'me@example.com',
			to_email: 'a@b.com',
			subject: 'Hi',
			content_text: 'Hello',
			reply_to: 'help@example.com',
		});
	});

	it('follows pages until the limit', async () => {
		const sizes: number[] = [];
		const ctx = context(
			[{ operation: 'getAll', projectId: 'p1', returnAll: false, limit: 130 }],
			({ qs }) => {
				sizes.push(qs.limit);
				return {
					items: Array.from({ length: qs.limit }, () => ({ reason: 'manual' })),
					next_cursor: 'c',
				};
			},
		);
		expect(await run(ctx)).toHaveLength(130);
		expect(sizes).toEqual([100, 30]);
	});

	it('shows the text of the API and what to do', async () => {
		const ctx = context([{ operation: 'add', projectId: 'p1', email: 'a@b.com' }], () => {
			throw apiFailure(403, {
				error: 'Changing data needs a paid plan',
				code: 'API_ACCESS_DENIED',
			});
		});
		await expect(run(ctx)).rejects.toMatchObject({
			message: 'Changing data needs a paid plan [Item 0]',
			description: expect.stringContaining('Upgrade'),
		});
	});
});

describe('ParseBounce Trigger', () => {
	const URL = 'https://n8n.example.com/webhook/1';
	const { webhookMethods, webhook } = new ParseBounceTrigger();
	const hooks = (data: Record<string, unknown>, reply: Reply) =>
		context([{ projectId: 'p1', events: ['bounce', 'complaint'] }], reply, {
			getWorkflowStaticData: () => data,
			getNodeWebhookUrl: () => URL,
		});
	const listed = (extra: object) => () => ({
		webhooks: [{ id: 'w1', url: URL, events: ['complaint', 'bounce'], enabled: true, ...extra }],
	});
	const call = (method: 'checkExists' | 'create' | 'delete', ctx: object) =>
		webhookMethods.default[method].call(ctx as any);

	it('creates a webhook and keeps its id and secret', async () => {
		const data = {};
		await call(
			'create',
			hooks(data, () => ({ id: 'w1', secret: 's' })),
		);
		expect(data).toEqual({ webhookId: 'w1', secret: 's' });
	});

	it('keeps an existing webhook that is up to date', async () => {
		expect(await call('checkExists', hooks({ webhookId: 'w1', secret: 's' }, listed({})))).toBe(
			true,
		);
	});

	it.each([
		['turned off', { enabled: false }, { webhookId: 'w1', secret: 's' }],
		['for other events', { events: ['bounce'] }, { webhookId: 'w1', secret: 's' }],
		['without a known secret', {}, {}],
	])('replaces a webhook that is %s', async (_, extra, data) => {
		const ctx = hooks(data, listed(extra));
		expect(await call('checkExists', ctx)).toBe(false);
		expect(ctx.requests).toContain('DELETE /projects/p1/webhooks/w1');
		expect(data).toEqual({});
	});

	it('treats a webhook that is already gone as deleted, but not other failures', async () => {
		const failing = (status: number) => () => {
			throw apiFailure(status, { error: 'x' });
		};
		expect(await call('delete', hooks({ webhookId: 'w1' }, failing(404)))).toBe(true);
		expect(await call('delete', hooks({ webhookId: 'w1' }, failing(500)))).toBe(false);
	});

	const receive = async (
		change: { secret?: string; age?: number; body?: string; signature?: string } = {},
	) => {
		const body = '{"type":"bounce"}';
		const timestamp = String(Math.floor(Date.now() / 1000) - (change.age ?? 0));
		const signature =
			'sha256=' + createHmac('sha256', 's').update(`${timestamp}.${body}`).digest('hex');
		const status = vi.fn(() => ({ json: vi.fn() }));
		const result = await webhook.call({
			getWorkflowStaticData: () => ({ secret: 'secret' in change ? change.secret : 's' }),
			getHeaderData: () => ({
				'x-parsebounce-timestamp': timestamp,
				'x-parsebounce-signature': change.signature ?? signature,
			}),
			getRequestObject: () => ({ rawBody: Buffer.from(change.body ?? body) }),
			getResponseObject: () => ({ status }),
			getBodyData: () => ({ type: 'bounce' }),
			helpers: { returnJsonArray: (json: object) => [{ json }] },
		} as any);
		return { result, status };
	};

	it('starts the workflow with a signed event', async () => {
		expect((await receive()).result).toEqual({ workflowData: [[{ json: { type: 'bounce' } }]] });
	});

	it.each([
		['a changed body', { body: '{"type":"open"}' }],
		['an old timestamp', { age: 301 }],
		['a wrong signature', { signature: 'sha256=00' }],
		['no known secret', { secret: undefined }],
	])('answers 401 to %s', async (_, change) => {
		const { result, status } = await receive(change);
		expect(status).toHaveBeenCalledWith(401);
		expect(result).toEqual({ noWebhookResponse: true });
	});
});
