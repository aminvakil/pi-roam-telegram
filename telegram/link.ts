// One cancellable long poll per enabled bot. The next getUpdates acknowledges inputs already handed to Pi,
// not their answers: the worker reports those separately, so a second message can still steer or stop a run.
import { setTimeout as sleep } from "node:timers/promises";
import type { BotStatus } from "../contract.ts";
import { Api, TelegramError } from "./api.ts";
import type { Bot, Update } from "./inbound.ts";

export class Link {
	readonly secret: string;
	readonly api: Api;
	readonly #abort = new AbortController();
	readonly #typing = new Map<string, { message: number; timer: ReturnType<typeof setInterval> }>();
	readonly #posts = new Map<string, Promise<void>>();

	constructor(secret: string, token: string) {
		this.secret = secret;
		this.api = new Api(token, this.#abort.signal);
	}

	stop() {
		this.#abort.abort();
		for (const chat of this.#typing.keys()) this.stopTyping(chat);
	}

	async listen(
		status: (value: BotStatus) => void,
		receive: (bot: Bot, update: Update) => Promise<void>,
		report: (err: unknown) => void,
	) {
		const signal = this.#abort.signal;
		let offset = 0;
		let delay = 1000;
		while (!signal.aborted) {
			try {
				status({ kind: "connecting" });
				const me = await this.api.me();
				if (signal.aborted) return;
				status({ kind: "connected", username: me.username, privacy: !me.can_read_all_group_messages });
				while (!signal.aborted) {
					const updates = await this.api.updates(offset);
					delay = 1000;
					for (const update of updates) {
						if (signal.aborted) return;
						await receive(me, update);
						offset = update.update_id + 1;
					}
				}
			} catch (error) {
				if (signal.aborted) return;
				if (error instanceof TelegramError && [401, 404, 409].includes(error.code)) {
					status({
						kind: "failed",
						detail:
							error.code === 409
								? "Another poller or webhook is using this bot."
								: "Telegram refused this token.",
					});
					return;
				}
				status({ kind: "connecting" });
				report(error);
				await sleep(delay, undefined, { signal }).catch(() => {});
				delay = Math.min(60000, delay * 2);
			}
		}
	}

	typing(chat: string, message: number) {
		this.stopTyping(chat);
		const until = Date.now() + 6 * 60 * 60_000;
		const show = () => {
			if (Date.now() >= until) return this.stopTyping(chat);
			void this.api.typing(chat).catch(() => {});
		};
		show();
		this.#typing.set(chat, { message, timer: setInterval(show, 4000) });
	}

	stopTyping(chat: string) {
		const active = this.#typing.get(chat);
		if (!active) return;
		clearInterval(active.timer);
		this.#typing.delete(chat);
		return active.message;
	}

	/** Keep the chunks of successive answers in order, independently of receiving messages. */
	async post(chat: string, text: string, replyTo?: number) {
		const previous = this.#posts.get(chat);
		const next = (previous ?? Promise.resolve()).catch(() => {}).then(() => this.api.post(chat, text, replyTo));
		this.#posts.set(chat, next);
		try {
			await next;
		} finally {
			if (this.#posts.get(chat) === next) this.#posts.delete(chat);
		}
	}
}
