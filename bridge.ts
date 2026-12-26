// Server-side state and routing. Chats are keyed by bot and Telegram chat id, never by the person
// who happens to be speaking. A positive id is the configured private chat, negative ids are groups.
import { randomBytes } from "node:crypto";
import {
	bool,
	type Ctx,
	eq,
	type FacetHost,
	invalid,
	opt,
	PersonId,
	type PiRoamPrincipal,
	query,
	reportError,
	SessionId,
	sessionOf,
	str,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { BotId, type BotStatus } from "./contract.ts";
import { TelegramBridge } from "./own.server.ts";
import { TelegramWorker } from "./own.ts";
import { telegramPlugin } from "./plugin.ts";
import { type Attachment, type Bot, inbound, isGroup, type Update } from "./telegram/inbound.ts";
import { Link } from "./telegram/link.ts";

const Bots = telegramPlugin.table("bots", {
	version: 1,
	columns: {
		bot: BotId,
		workspace: WorkspaceId,
		owner: PersonId,
		token: str(),
		application: str(),
		user: str(),
		enabled: bool(),
	},
	key: ["bot"],
});
const Chats = telegramPlugin.table("chats", {
	version: 1,
	columns: { bot: BotId, chat: str(), name: str(), on: bool(), session: opt(SessionId) },
	key: ["bot", "chat"],
});

type Context = Ctx<PiRoamPrincipal>;

export function serveBridge(host: FacetHost<PiRoamPrincipal>) {
	host.serve(TelegramBridge, (_params, self) => {
		const bots = self.table(Bots);
		const chats = self.table(Chats);
		const botRows = self.query(bots, query(Bots), 500);
		const chatRows = self.query(chats, query(Chats), 10000);
		const secrets = self.get(Secrets, {});
		const runtime = self.registry(ServerRuntime);
		const machines = self.registry(MachineConnections);
		const statuses = self.writable<Record<string, BotStatus>>({});
		const links = self.open(
			async () => new Map<BotId, Link>(),
			(running) => {
				for (const link of running.values()) link.stop();
				running.clear();
			},
		);
		const asServer = <T>(fn: (root: Context) => Promise<T>, ctx: Context) => runtime.value.host.root(fn, ctx);

		// A linked session follows a move or rename. An archive or deletion starts a fresh one on the next message.
		const sessionFor = (bot: BotId, chat: string, name: string, session: SessionId | undefined, ctx: Context) =>
			asServer(async (root) => {
				const things = await root.get(Things, {});
				if (session) {
					const [state] = await things.archivedOf({ workspaces: [session] }, root);
					if (state && !state.archived) return session;
				}
				const row = await self.tx((tx) => tx.get(bots, { bot }), root);
				if (!row) throw invalid("args", "telegram: bot removed");
				const { workspace } = await makeWorkspace(
					things,
					SessionWorkspace,
					{
						workspace: row.workspace,
						name: chat.startsWith("-") ? name : "Telegram",
						input: { shared: false },
						by: { kind: "person", person: row.owner },
					},
					root,
				);
				const id = sessionOf(workspace);
				await self.tx(async (tx) => tx.update(chats, { bot, chat }, { session: id }), root);
				return id;
			}, ctx);

		// Telegram file URLs contain the token. Download here and send only the bytes to the agent's machine.
		const saveFile = async (link: Link, session: SessionId, file: Attachment, ctx: Context) => {
			const name = safeName(file.name);
			try {
				const host = await asServer(async (root) => {
					const location = await (await root.get(TelegramWorker, { session })).location({}, root);
					if (!location) throw new Error("the session works on no machine");
					return reachMachine(await root.get(Things, {}), machines.value, session, location.machine, root);
				}, ctx);
				if (!host) throw new Error("the session's machine is unavailable");
				const env = host.env;
				const folder = await env.joinPath([host.uploads, session], ctx);
				if (!folder.ok) throw folder.error;
				const made = await env.createDir(folder.value, { recursive: true }, ctx);
				if (!made.ok) throw made.error;
				const path = await env.joinPath([folder.value, `${randomBytes(4).toString("hex")}-${name}`], ctx);
				if (!path.ok) throw path.error;
				const written = await env.writeFile(path.value, await link.api.download(file), ctx);
				if (!written.ok) throw written.error;
				const hint = /\.(png|jpe?g|gif|webp)$/i.test(name) ? "; an image: read it to see it" : "";
				return `[attachment: ${name}, saved at ${path.value}${hint}]`;
			} catch (error) {
				return `[attachment: ${name}, not downloaded: ${error instanceof Error ? error.message : "unavailable"}]`;
			}
		};

		const receive = async (bot: BotId, link: Link, me: Bot, update: Update, ctx: Context) => {
			const m = update.message;
			const member = update.my_chat_member;
			const source = m?.chat ?? member?.chat;
			if (!source || links.value.get(bot) !== link) return;
			const chat = String(source.id);
			const group = isGroup(source);
			const gone = member && ["left", "kicked"].includes(member.new_chat_member.status);
			// Only groups are discovered. Neither a private message nor a Settings switch can enroll a new private user.
			const row = await self.tx(async (tx) => {
				const key = { bot, chat };
				const old = await tx.get(chats, key);
				if (source.type === "private") return old;
				if (!group || gone) {
					if (old) tx.delete(chats, key);
					return;
				}
				const name = source.title?.trim() || `Telegram group ${chat}`;
				if (!old) tx.put(chats, { bot, chat, on: false, name });
				else if (old.name !== name) tx.update(chats, key, { name });
				return old;
			}, ctx);
			if (!m || !row?.on) return;
			const input = inbound(m, me);
			if (!input) return;
			const { command } = input;
			if (command) {
				const session = row.session;
				let text = command === "stop" ? "Nothing is running." : "Send a message to start a session first.";
				if (session) {
					try {
						({ text } = await asServer(
							async (root) => (await root.get(TelegramWorker, { session })).command({ command }, root),
							ctx,
						));
						if (command === "stop") link.stopTyping(chat);
					} catch (error) {
						reportError("telegram: command", error, ctx);
						text = "Could not reach Pi.";
					}
				}
				await link
					.post(chat, text, m.message_id)
					.catch((error) => reportError("telegram: command reply", error, ctx));
				return;
			}
			link.typing(chat, m.message_id);
			try {
				const session = await sessionFor(bot, chat, row.name, row.session, ctx);
				let text = input.text;
				if (input.file) text = [text, await saveFile(link, session, input.file, ctx)].filter(Boolean).join("\n");
				if (links.value.get(bot) !== link || !(await self.tx((tx) => tx.get(chats, { bot, chat }), ctx))?.on)
					return;
				await asServer(
					async (root) =>
						(await root.get(SessionControl, { session })).send(
							{
								text,
								author: { kind: "plugin", plugin: telegramPlugin.name, name: `${input.author} (Telegram)` },
								requestId: `telegram:${chat}:${m.message_id}`,
								whenBusy: "steer",
							},
							root,
						),
					ctx,
				);
			} catch (error) {
				link.stopTyping(chat);
				throw error;
			}
		};

		// The listener needs the lifetime of the live server, not that of the call that saved a token.
		const live = new Promise<Context>((resolve) =>
			self.onLive(async (ctx) => {
				resolve(ctx);
				await new Promise<void>((done) => ctx.abortSignal?.addEventListener("abort", () => done(), { once: true }));
			}),
		);
		self.onLive(async (ctx) => {
			// Collect a secret left by a save interrupted before its transaction committed.
			const rows = await self.tx((tx) => tx.page(bots, query(Bots), 500), ctx);
			for (const row of rows.items)
				await secrets.keepOnly({ thing: row.bot, tokens: row.token ? [row.token] : [] }, ctx);
		});

		self.on(botRows, async ({ value: rows }, ctx) => {
			const running = links.value;
			const wanted = new Map(rows.filter((row) => row.enabled && row.token).map((row) => [row.bot, row]));
			for (const [bot, link] of running) {
				if (wanted.get(bot)?.token === link.secret) continue;
				link.stop();
				running.delete(bot);
				const next = { ...statuses.value };
				delete next[bot];
				statuses.set(next);
			}
			for (const [bot, row] of wanted) {
				if (running.has(bot)) continue;
				const status = (value: BotStatus) => statuses.set({ ...statuses.value, [bot]: value });
				let token: string;
				try {
					token = await withSecret(
						secrets,
						{ thing: bot, token: row.token },
						(bytes) => new TextDecoder().decode(bytes),
						ctx,
					);
				} catch (error) {
					reportError("telegram: secret", error, ctx);
					status({ kind: "failed", detail: "Cannot read the bot token from Secrets." });
					continue;
				}
				const link = new Link(row.token, token);
				running.set(bot, link);
				void live.then((background) =>
					link.listen(
						(value) => {
							if (running.get(bot) === link) status(value);
						},
						(me, update) => receive(bot, link, me, update, background),
						(error) => reportError("telegram: receiving updates", error, background),
					),
				);
			}
		});

		const destination = (session: SessionId) => {
			const row = chatRows.value.find((row) => row.on && row.session === session);
			const link = row && links.value.get(row.bot);
			return row && link ? { link, chat: row.chat } : undefined;
		};

		return {
			bots: self.derive([botRows, chatRows, statuses], ([rows, list, now]) =>
				Object.fromEntries(
					rows.map((row) => {
						const status: BotStatus = !row.enabled
							? { kind: "off" }
							: !row.token
								? { kind: "no-token" }
								: (now[row.bot] ?? { kind: "connecting" });
						return [
							row.bot,
							{
								status,
								token: !!row.token,
								enabled: row.enabled,
								chats: list
									.filter((c) => c.bot === row.bot)
									.map((c) => ({ chat: c.chat, name: c.name, on: c.on, session: c.session ?? null })),
							},
						];
					}),
				),
			),
			sessions: self.derive([chatRows], ([rows]) =>
				Object.fromEntries(
					rows.flatMap((row) =>
						row.on && row.session ? [[row.session, { chat: row.chat, name: row.name }]] : [],
					),
				),
			),
			made: ({ bot, workspace, owner }, ctx) =>
				self.tx(async (tx) => {
					tx.put(bots, { bot, workspace, owner, token: "", application: "", user: "", enabled: true });
					return null;
				}, ctx),
			setToken: async ({ bot, token, user }, ctx) => {
				const application = /^([1-9]\d*):[\w-]+$/.exec(token.trim())?.[1];
				if (!application) throw invalid("args", "Use the bot token from BotFather.");
				const value = new TextEncoder().encode(token.trim());
				let secret: string;
				try {
					secret = await secrets.put({ thing: bot, value }, ctx);
				} finally {
					value.fill(0);
				}
				let before: string;
				try {
					before = await self.tx(async (tx) => {
						const row = await tx.get(bots, { bot });
						if (!row) throw invalid("args", "telegram: bot removed");
						// Resetting a token preserves sessions. Switching bot or owner never redirects their old answers.
						const changed = row.application !== application;
						if (changed) tx.deleteWhere(chats, (c) => eq(c.bot, bot));
						else if (row.user && row.user !== user) tx.delete(chats, { bot, chat: row.user });
						if (user && (changed || row.user !== user))
							tx.put(chats, { bot, chat: user, on: true, name: "Private chat" });
						tx.update(bots, { bot }, { application, user, token: secret });
						return row.token;
					}, ctx);
				} catch (error) {
					await secrets.remove({ thing: bot, token: secret }, ctx);
					throw error;
				}
				if (before) await secrets.remove({ thing: bot, token: before }, ctx);
				return null;
			},
			removeToken: async ({ bot }, ctx) => {
				const before = await self.tx(async (tx) => {
					const row = await tx.get(bots, { bot });
					if (row?.token) tx.update(bots, { bot }, { token: "" });
					return row?.token;
				}, ctx);
				if (before) await secrets.remove({ thing: bot, token: before }, ctx);
				return null;
			},
			setEnabled: ({ bot, enabled }, ctx) =>
				self.tx(async (tx) => {
					tx.update(bots, { bot }, { enabled });
					return null;
				}, ctx),
			switchChat: async ({ bot, chat, on }, ctx) => {
				await self.tx(async (tx) => {
					if (!(await tx.get(chats, { bot, chat }))) throw invalid("args", "telegram: unknown chat");
					tx.update(chats, { bot, chat }, { on });
				}, ctx);
				if (!on) links.value.get(bot)?.stopTyping(chat);
				return null;
			},
			clear: ({ bot }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(bots, { bot });
					tx.deleteWhere(chats, (c) => eq(c.bot, bot));
					return null;
				}, ctx),
			ended: async ({ session, end }) => {
				const target = destination(session);
				if (!target) return null;
				const { link, chat } = target;
				const replyTo = link.stopTyping(chat);
				if (end.kind !== "quiet") {
					const text =
						end.kind === "answer"
							? end.text
							: `⚠️ No answer (${end.reason}${end.detail ? `: ${end.detail}` : ""})`;
					void link
						.post(chat, text, replyTo)
						.catch(async (error) => reportError("telegram: posting answer", error, await live));
				}
				return null;
			},
			sendFile: async ({ session, name, data, text }) => {
				const target = destination(session);
				if (!target) throw invalid("args", "telegram: no enabled chat for this session");
				await target.link.api.postFile(target.chat, name, data, text);
				return { chat: target.chat };
			},
		};
	});
}

function safeName(name: string): string {
	const safe = name
		.replace(/[^A-Za-z0-9._-]+/g, "_")
		.replace(/^\.+/, "_")
		.slice(-100);
	return safe === "" ? "file" : safe;
}
