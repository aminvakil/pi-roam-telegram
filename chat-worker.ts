// `TelegramWorker` on a session's worker, for the server alone: the chat commands (stop, status, compact) on a
// conversation, and where a conversation works (the server writes attachments there).

import {
	type Admission,
	allow,
	type Context,
	type Ctx,
	constant,
	deny,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
	type SessionId,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationId } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { InboxDoc, LiveDoc } from "@earendil-works/pi-roam/v1/worker";
import { type OpenHarness, SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { stopConversation } from "@earendil-works/pi-roam/v1/worker/sessions";
import { type Command, TelegramWorker } from "./own.ts";

const SERVER: Admission<Record<string, never>> = allow({});
const NOT_SERVER: Admission<never> = deny("telegram: the server only");

/** Serves `TelegramWorker` on a session's worker `host`. */
export function serveChatWorker(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		TelegramWorker,
		({ session }, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const settings = self.registry(SessionSettings);
			const open = async (ctx: Context): Promise<OpenHarness> =>
				(await until(harness, (value) => value !== undefined, ctx))!;
			const main = async (ctx: Context): Promise<ConversationKey> => {
				const known = await until(settings, (value) => value !== undefined, ctx);
				if (known === null || known === undefined || !known.known)
					throw invalid("args", "telegram: no main conversation");
				return known.main;
			};
			return {
				command: async ({ command }, ctx) => {
					const harnessNow = await open(ctx);
					const key = await main(ctx);
					return { text: await run(command, harnessNow, key, session, ctx) };
				},
				location: async (_, ctx) => {
					const harnessNow = await open(ctx);
					const key = await main(ctx);
					// A worker just started: its settings (where the conversation works) applied first.
					await harnessNow.ready(ctx);
					return (await harnessNow.location(key, ctx)) ?? null;
				},
			};
		},
		{
			admit: (_params, principal) => constant(principal.kind === "server" ? SERVER : NOT_SERVER),
		},
	);
}

/** Runs chat command `command` on conversation `key` of session `session`: its reply's words. */
async function run(
	command: Command,
	open: OpenHarness,
	key: ConversationKey,
	session: SessionId,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<string> {
	const id = conversationId(key);
	const live = await open.durable.snapshot(LiveDoc, id, ctx);
	const inbox = await open.durable.snapshot(InboxDoc, id, ctx);
	const queued = (inbox?.items ?? []).filter((item) => item.mode !== "write").length;
	const working = live?.run !== undefined;
	const compacting = live?.compactions?.length ?? 0;
	switch (command) {
		case "stop": {
			if (!working && queued === 0) return "Nothing is running.";
			await stopConversation(open, key, ctx);
			return "Stopped.";
		}
		case "compact": {
			const feed = await ctx.get(AgentConversation, { session, conversation: key });
			await withTicks(feed, "configure")!.compact({}, ctx);
			return "Compacting the context.";
		}
		case "status":
			return [
				`Working: ${working ? "yes" : "no"}`,
				...(compacting > 0 ? ["Compacting: yes"] : []),
				`Queued: ${queued}`,
			].join("\n");
	}
}
