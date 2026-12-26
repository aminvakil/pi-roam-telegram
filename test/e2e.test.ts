// A real Pi Roam server and worker with a scripted model. Only Telegram is a local stand-in.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	ThingsList,
	until,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { makeThing, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import { type BotId, BotKind } from "../contract.ts";
import { TelegramRelay } from "../own.ts";
import { ann, bob, group, me, startTelegram, TOKEN } from "./fake-telegram.ts";

let tg: Awaited<ReturnType<typeof startTelegram>>;
let t: TestServer;
let owner: PagePerson;
let pi: WorkspaceId;
let bot: BotId;
const groupId = String(group.id);
const dm = { id: ann.id, type: "private" } as const;

async function asOwner<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return (await t.client(owner, context)).root(fn, context);
}

/** Has new sessions in Pi start on a faux model answering with `script`: Pi's session defaults name it. */
async function startSessionsOn(script: readonly string[]): Promise<void> {
	const provider = await testModelProvider(t, { workspace: pi, by: owner, script }, context);
	const defaults = await until(
		(await t.host.get(OneThing, { kind: SessionDefaultsKind.name }, context)).thing,
		(id) => id !== "",
		within("Pi's session defaults", context),
	);
	await asOwner(async (ctx) => {
		const ref = await ctx.get(SessionDefaultsKind.contract, {
			workspace: pi,
			thing: ids.thing(defaults, SessionDefaultsKind),
		});
		await withTicks(ref, "edit")!.setFields(
			{ model: { provider, model: ids.model("faux-1"), thinking: "off" } },
			ctx,
		);
	});
}

function onBot<T>(fn: (ref: Reference<typeof BotKind.contract>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return asOwner(async (ctx) => fn(await ctx.get(BotKind.contract, { workspace: pi, thing: bot }), ctx));
}

async function mainFeed(session: SessionId, ctx: Ctx<PiRoamPrincipal>) {
	const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const [row] = (await until(things.list, (list) => list.rows.length > 0, within("A's row", ctx))).rows;
	const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
	const main = (await until(agent.main, (key) => key !== null, within("A's main", ctx)))!;
	return ctx.get(AgentConversation, { session, conversation: main });
}

/** The texts of the inputs of `session`'s main conversation, oldest first. */
function inputsOf(session: SessionId): Promise<string[]> {
	return asOwner(async (ctx) => {
		const feed = await mainFeed(session, ctx);
		const view = (await until(
			withTicks(feed, "read")!.view,
			(now) => now !== null,
			within("the view", ctx),
		)) as ConversationView;
		return view.entries.flatMap((entry) => {
			if (inputAuthor(entry) === undefined) return [];
			const message = entry.model?.[0];
			if (message?.role !== "user" || typeof message.content === "string") return [];
			return [message.content.map((part) => (part.type === "text" ? part.text : "")).join("")];
		});
	});
}

function answers(view: ConversationView | null): string[] {
	return (view?.entries ?? []).flatMap((entry) => {
		const message = entry.model?.[0];
		if (entry.kind !== "pi.assistant" || message?.role !== "assistant") return [];
		return [message.content.map((part) => (part.type === "text" ? part.text : "")).join("")];
	});
}

beforeEach(async () => {
	tg = await startTelegram();
	t = await testServer({ plugins: [tg.plugin, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	await startSessionsOn(["First", "Second", "NO_REPLY", "Fourth"]);
	bot = await t.host.root(
		async (ctx) =>
			(
				await makeThing(
					await ctx.get(Things, {}),
					BotKind,
					{ workspace: pi, name: "Telegram bot", input: {}, by: { kind: "person", person: owner.person } },
					ctx,
				)
			).thing,
		context,
	);
	await onBot(async (ref, ctx) => {
		await withTicks(ref, "edit")!.setToken({ token: TOKEN, user: String(ann.id) }, ctx);
		await until(ref.status!, (s) => s.kind === "connected", within("connected", ctx));
	});
});

afterEach(async () => {
	await t?.close(context);
	await tg?.close();
});

function sessionFor(chat: string) {
	return onBot(async (ref, ctx) => {
		const rows = await until(
			ref.chats!,
			(rows) => rows.some((c) => c.chat === chat && c.session),
			within("session", ctx),
		);
		return rows.find((c) => c.chat === chat)!.session!;
	});
}

it("allows everyone only in enabled groups; a private chat remains separate and owner-only", async () => {
	tg.message({ chat: { type: "private", id: bob.id }, from: bob, text: "stranger" });
	tg.message({ chat: { type: "channel", id: -500 }, from: bob, text: "/ask@PiBot channel" });
	tg.message({ chat: { ...group, id: -700, is_forum: true }, from: bob, text: "/ask@PiBot forum" });
	tg.message({ chat: group, from: bob, text: "/ask@PiBot still disabled" });
	tg.message({ chat: dm, from: ann, text: "private" });
	const first = await tg.waitFor(1);
	assert.equal(first.chat_id, String(ann.id));
	const personal = await sessionFor(String(ann.id));
	await onBot(async (ref, ctx) => {
		const chats = await until(ref.chats!, (rows) => rows.length >= 2, within("group discovered", ctx));
		assert.equal(chats.length, 2);
		assert.deepEqual(
			chats.find((c) => c.chat === groupId),
			{ chat: groupId, name: group.title, on: false, session: null },
		);
		await withTicks(ref, "edit")!.switchChat({ chat: groupId, on: true }, ctx);
	});
	tg.message({ chat: group, from: bob, text: "ordinary chatter" });
	tg.message({ chat: group, from: bob, is_topic_message: true, text: "/ask@PiBot topic" });
	const id = tg.message({
		chat: group,
		from: bob,
		text: "@PiBot hello",
		entities: [{ type: "mention", offset: 0, length: 6 }],
	});
	const reply = await tg.waitFor(2);
	assert.equal(reply.chat_id, groupId);
	assert.equal(reply.text, "First");
	assert.equal(reply.reply_parameters?.message_id, id);
	const shared = await sessionFor(groupId);
	assert.notEqual(shared, personal);
	// Settings, Secrets, and the group's session must survive without a browser opening the bot again.
	t = await t.restart(context);
	tg.message({ chat: group, from: ann, text: "again", reply_to_message: { chat: group, from: me, message_id: 10 } });
	assert.equal((await tg.waitFor(3)).text, "Second");
	tg.message({ chat: group, from: bob, text: "/status@PiBot" });
	assert.match((await tg.waitFor(4)).text, /Working: no/);
	const inputs = await inputsOf(shared);
	assert.equal(inputs.length, 2);
	assert.match(inputs[0], /hello/);
	assert.match(inputs[1], /again/);
	assert.equal((await inputsOf(personal)).length, 1);
	assert.equal(await sessionFor(groupId), shared);
	tg.member("left");
	await onBot(async (ref, ctx) => {
		await until(ref.chats!, (rows) => rows.length === 1, within("group removed", ctx));
	});
	await assert.rejects(
		t.host.root(
			async (ctx) =>
				(await ctx.get(TelegramRelay, { session: shared })).sendFile({ data: new Uint8Array([1]), name: "x" }, ctx),
			context,
			{ principal: { kind: "worker", session: shared } },
		),
		/no enabled chat/,
	);
});

it("bridges two different groups independently, and never receives private inputs in groups-only mode", async () => {
	const other = { type: "group", id: -42, title: "Friends" } as const;
	await onBot(async (ref, ctx) => {
		const edit = withTicks(ref, "edit")!;
		await edit.setToken({ token: TOKEN, user: "" }, ctx);
		await until(ref.chats!, (rows) => rows.length === 0, within("private chat unlinked", ctx));
		tg.member("member");
		tg.message({ chat: other, from: ann, text: "/ask@PiBot ignored" });
		await until(ref.chats!, (rows) => rows.length === 2, within("groups seen", ctx));
		for (const chat of [groupId, String(other.id)]) await edit.switchChat({ chat, on: true }, ctx);
	});
	tg.message({ chat: dm, from: ann, text: "private" });
	tg.message({ chat: group, from: bob, text: "/ask@PiBot hey" });
	assert.equal((await tg.waitFor(1)).chat_id, groupId);
	tg.message({ chat: other, from: bob, text: "/ask@Pibot hi" });
	assert.equal((await tg.waitFor(2)).chat_id, String(other.id));
	assert.notEqual(await sessionFor(groupId), await sessionFor(String(other.id)));
	await onBot(async (ref, ctx) => {
		await withTicks(ref, "edit")!.switchChat({ chat: groupId, on: false }, ctx);
	});
	tg.message({ chat: group, from: ann, text: "/status@PiBot" });
	tg.message({ chat: other, from: ann, text: "/status@PiBot" });
	assert.equal((await tg.waitFor(3)).chat_id, String(other.id));
});

it("relays attachments on the session's machine and suppresses Pi-only and NO_REPLY answers", async () => {
	tg.message({ chat: dm, from: ann, document: { file_id: "123", file_name: "notes.txt" }, caption: "read this" });
	await tg.waitFor(1);
	const session = await sessionFor(String(ann.id));
	const [input] = await inputsOf(session);
	const path = /\[attachment: notes\.txt, saved at ([^\]]+)\]/.exec(input)?.[1];
	assert.ok(path, input);
	assert.equal(await readFile(path, "utf8"), "test attachment");
	await t.host.root(
		async (ctx) =>
			(await ctx.get(TelegramRelay, { session })).sendFile(
				{ name: "file.txt", data: new TextEncoder().encode("hello") },
				ctx,
			),
		context,
		{ principal: { kind: "worker", session } },
	);
	assert.equal(tg.files[0].get("chat_id"), String(ann.id));
	assert.equal(await (tg.files[0].get("document") as File).text(), "hello");
	await asOwner(async (ctx) => {
		const feed = await mainFeed(session, ctx);
		await withTicks(feed, "send")!.submit({ parts: ["From Pi"], whenBusy: "steer", requestId: uuidv7() }, ctx);
		await until(
			withTicks(feed, "read")!.view,
			(view) => answers(view as ConversationView | null).includes("Second"),
			within("answer in Pi", ctx),
		);
	});
	tg.message({ chat: dm, from: ann, text: "silence" });
	await asOwner(async (ctx) => {
		const feed = await mainFeed(session, ctx);
		await until(
			withTicks(feed, "read")!.view,
			(view) => answers(view as ConversationView | null).includes("NO_REPLY"),
			within("quiet answer", ctx),
		);
	});
	tg.message({ chat: dm, from: ann, text: "now speak" });
	assert.equal((await tg.waitFor(2)).text, "Fourth");
});
