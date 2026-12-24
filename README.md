# @parsebounce/n8n-nodes-parsebounce

n8n nodes for [ParseBounce](https://parsebounce.com/n8n). Start a workflow when an email bounces or gets a spam complaint, check addresses, and send emails through your own provider.

ParseBounce collects bounces, complaints and delivery events from Amazon SES, SendGrid, Mailgun, SparkPost, Postmark, Mandrill, SendPulse and Resend. These nodes work the same way with all of them, so you can change the email provider without changing your workflows.

[n8n](https://n8n.io/) is a [fair-code licensed](https://docs.n8n.io/sustainable-use-license/) workflow automation platform.

[Installation](#installation) · [Credentials](#credentials) · [Operations](#operations) · [Usage](#usage) · [Example workflows](#example-workflows) · [Plans](#plans) · [Compatibility](#compatibility) · [Resources](#resources)

## Installation

The nodes are [verified by n8n](https://n8n.io/integrations/parsebounce/) and work in n8n Cloud and on self-hosted n8n.

1. Open a workflow and add a node.
2. Search for **ParseBounce** and choose it under **More from the community**.
3. Click **Install**. Only an owner or admin of the n8n instance can do this. After that, everyone on the instance can use the nodes.

If the search does not find it, verified community nodes may be turned off on your instance. In n8n Cloud, an owner can turn them on in the instance settings. On your own server, you can also install `@parsebounce/n8n-nodes-parsebounce` in **Settings > Community nodes**, see the [n8n documentation](https://docs.n8n.io/integrations/community-nodes/installation/).

## Credentials

You need a ParseBounce account. The Free plan is enough to start.

1. [Sign up](https://parsebounce.com) and create a project.
2. Connect your email provider in **Settings > Email Tracking**: paste the webhook URL from ParseBounce into the provider.
3. Open **Profile > API Keys**, click **Create Key** and copy the key. It is shown only once.
4. In n8n, create a **ParseBounce API** credential and paste the key.

## Operations

### ParseBounce Trigger

Starts the workflow on the events you choose: bounce, complaint, delivery, deferred, reject, send, open, click, unsubscribe.

n8n creates the webhook in your ParseBounce project when you activate the workflow and deletes it when you deactivate the workflow. Every request is signed, and the node refuses requests without a valid signature.

### ParseBounce

| Resource      | Operation   | What it does                                                                            |
| ------------- | ----------- | --------------------------------------------------------------------------------------- |
| Suppression   | Check       | Tells whether an address bounced, complained or was blocked by hand                     |
| Suppression   | Get Many    | Lists suppressed addresses                                                              |
| Suppression   | Add         | Stops sending to an address (paid plans)                                                |
| Suppression   | Remove      | Allows sending to an address again (paid plans)                                         |
| Email         | Send        | Sends an email through your own provider, unless the address is suppressed (paid plans) |
| Email Address | Get History | Lists the last 50 messages to an address and what happened to them                      |

You can also use the ParseBounce node as a tool of an AI agent.

## Usage

An event looks like this:

```json
{
	"id": "evt_8f2k1",
	"type": "bounce",
	"created_at": "2026-12-22T14:30:00.000Z",
	"project_id": "prj_abc123xyz",
	"data": {
		"email": "nathan@example.com",
		"message_id": "0100018c-1234",
		"provider": "ses",
		"from": "hello@yourapp.com",
		"subject": "Reset your password",
		"bounce": {
			"type": "hard",
			"sub_type": "General",
			"reason": "550 5.1.1 The email account does not exist"
		}
	}
}
```

- To react only to permanent bounces, add an **If** node with the condition `{{ $json.data.bounce.type }}` is equal to `hard`.
- ParseBounce sends an event again when your n8n does not answer. The `id` stays the same, so you can skip duplicates with the **Remove Duplicates** node.
- **Check** sends up to 100 items in one request, so it is fast for long lists.
- **Send** uses a provider that you connected in ParseBounce under **Settings > Email Sending**. ParseBounce does not send to suppressed addresses.
- n8n must be reachable from the internet over HTTPS to receive events. On your own server, set [`N8N_WEBHOOK_URL`](https://docs.n8n.io/hosting/configuration/configuration-examples/webhook-url/) (`WEBHOOK_URL` in older versions).
- To try a workflow, click **Execute workflow** and send a test event in ParseBounce: **Settings > Webhooks > Send test**.

## Example workflows

Import a file in n8n with **Import from File**, then choose your credential and project.

- [Bounces and complaints to Slack](examples/bounce-to-slack.json)
- [Skip suppressed addresses before sending](examples/check-before-sending.json)

## Plans

|                             | Free                   | Paid plans       |
| --------------------------- | ---------------------- | ---------------- |
| Trigger events              | Bounces and complaints | All              |
| Webhooks per project        | 2                      | 10               |
| API requests per month      | 1,000                  | No monthly limit |
| Send emails                 | No                     | Yes              |
| Add and remove suppressions | No                     | Yes              |

An active workflow uses one webhook. While you test the same workflow, n8n uses a second one.

## Compatibility

Tested with n8n 3.7.4.

## Resources

- [ParseBounce for n8n](https://parsebounce.com/n8n)
- [Setup guide](https://parsebounce.com/docs/integrations/n8n)
- [ParseBounce webhooks](https://parsebounce.com/docs/api/webhooks)
- [ParseBounce API](https://parsebounce.com/docs/api)
- [n8n community nodes](https://docs.n8n.io/integrations/#community-nodes)

## Version history

See [CHANGELOG.md](CHANGELOG.md).
