// Telegram's Bot API, server only. The token occurs in both kinds of URL; don't expose the URL in any error.
import { setTimeout as sleep } from "node:timers/promises";
import type { Attachment, Bot, Update } from "./inbound.ts";

const DOWNLOAD_MAX = 20 * 1024 * 1024;
const MESSAGE_MAX = 4096;

export class TelegramError extends Error {
	readonly code: number;
	constructor(code: number, detail: string) {
		super(`Telegram (${code}): ${detail}`);
		this.code = code;
	}
}

/** Prefer line and word boundaries. Never split a UTF-16 surrogate pair. */
export function chunks(text: string): string[] {
	const parts: string[] = [];
	while (text.length > MESSAGE_MAX) {
		const head = text.slice(0, MESSAGE_MAX);
		let cut = head.lastIndexOf("\n") + 1 || head.lastIndexOf(" ") + 1;
		if (cut < MESSAGE_MAX / 2) cut = /[\uD800-\uDBFF]$/.test(head) ? MESSAGE_MAX - 1 : MESSAGE_MAX;
		parts.push(text.slice(0, cut));
		text = text.slice(cut);
	}
	if (text) parts.push(text);
	return parts.filter((part) => part.trim());
}

export class Api {
	readonly #token: string;
	readonly #signal: AbortSignal;
	readonly #url = process.env.PI_TELEGRAM_API_URL ?? "https://api.telegram.org";

	constructor(token: string, signal: AbortSignal) {
		this.#token = token;
		this.#signal = signal;
	}

	async #call<T>(method: string, args: object): Promise<T> {
		const form = args instanceof FormData;
		for (let attempt = 1; ; attempt++) {
			const response = await fetch(`${this.#url}/bot${this.#token}/${method}`, {
				method: "POST",
				headers: form ? undefined : { "content-type": "application/json" },
				body: form ? args : JSON.stringify(args),
				signal: AbortSignal.any([this.#signal, AbortSignal.timeout(60000)]),
				redirect: "error",
			}).catch(() => {
				throw new Error(`Telegram: ${method} failed to connect`);
			});
			const body = (await response.json().catch(() => null)) as {
				ok: boolean;
				result: T;
				error_code?: number;
				description?: string;
				parameters?: { retry_after?: number };
			} | null;
			if (response.ok && body?.ok) return body.result;
			const code = body?.error_code ?? response.status;
			if (attempt < 5 && (code === 429 || code >= 500)) {
				await sleep(1000 * (body?.parameters?.retry_after ?? attempt), undefined, { signal: this.#signal });
				continue;
			}
			throw new TelegramError(
				code,
				(body?.description ?? "Invalid API response").replaceAll(this.#token, "[redacted]"),
			);
		}
	}

	me() {
		return this.#call<Bot>("getMe", {});
	}

	updates(offset: number) {
		return this.#call<Update[]>("getUpdates", {
			offset,
			timeout: 30,
			allowed_updates: ["message", "my_chat_member"],
		});
	}

	typing(chat: string) {
		return this.#call("sendChatAction", { chat_id: chat, action: "typing" });
	}

	async post(chat: string, text: string, replyTo?: number) {
		for (const [i, part] of chunks(text).entries()) {
			await this.#call("sendMessage", {
				chat_id: chat,
				text: part,
				...(i === 0 && replyTo
					? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } }
					: {}),
			});
		}
	}

	async postFile(chat: string, name: string, data: Uint8Array, caption = "") {
		const form = new FormData();
		form.set("chat_id", chat);
		form.set("document", new Blob([new Uint8Array(data)]), name);
		form.set("caption", caption);
		await this.#call("sendDocument", form);
	}

	async download(file: Attachment) {
		if ((file.file_size ?? 0) > DOWNLOAD_MAX) throw new Error("larger than 20 MiB");
		const { file_path } = await this.#call<{ file_path?: string }>("getFile", { file_id: file.file_id });
		if (!file_path) throw new Error("Telegram gave no file path");
		const response = await fetch(`${this.#url}/file/bot${this.#token}/${file_path}`, {
			signal: AbortSignal.any([this.#signal, AbortSignal.timeout(60000)]),
			redirect: "error",
		}).catch(() => {
			throw new Error("Telegram download failed");
		});
		if (!response.ok || !response.body) throw new Error(`Download failed (${response.status})`);
		const parts: Uint8Array[] = [];
		let size = 0;
		for await (const part of response.body) {
			size += part.length;
			if (size > DOWNLOAD_MAX) throw new Error("larger than 20 MiB");
			parts.push(part);
		}
		return Buffer.concat(parts);
	}
}
