// Local Bot API with Telegram's offset semantics: an update disappears only on a later getUpdates.
import { cp, mkdtemp, readdir, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import type { Message, Update } from "../telegram/inbound.ts";

export const TOKEN = "123456:stand_in";
export const group = { id: -10001, type: "supergroup", title: "Friends" } as const;
export const me = { id: 123456, username: "PiBot", is_bot: true, first_name: "Pi" };
export const ann = { id: 41, is_bot: false, first_name: "Ann" };
export const bob = { id: 42, is_bot: false, first_name: "Bob" };

export async function startTelegram() {
	const updates: Update[] = [];
	const posted: { chat_id: string; text: string; reply_parameters?: { message_id: number } }[] = [];
	const files: FormData[] = [];
	const server = createServer(async (req, res) => {
		const send = (result: unknown) => res.end(JSON.stringify({ ok: true, result }));
		if (req.url === `/file/bot${TOKEN}/notes.txt`) return res.end("test attachment");
		if (!req.url?.startsWith(`/bot${TOKEN}/`)) {
			res.writeHead(401);
			return res.end(JSON.stringify({ ok: false, error_code: 401 }));
		}
		const chunks: Buffer[] = [];
		for await (const chunk of req) chunks.push(chunk);
		const bytes = Buffer.concat(chunks);
		if (req.url.endsWith("/sendDocument")) {
			files.push(
				await new Response(bytes, { headers: { "content-type": req.headers["content-type"]! } }).formData(),
			);
			return send({});
		}
		const body = JSON.parse(bytes.toString());
		switch (req.url.split("/").at(-1)) {
			case "getMe":
				return send(me);
			case "getUpdates":
				while (updates.length && updates[0].update_id < body.offset) updates.shift();
				if (!updates.length) await sleep(40);
				return send(updates);
			case "sendMessage":
				posted.push(body);
				return send({});
			case "sendChatAction":
				return send(true);
			case "getFile":
				return send({ file_path: "notes.txt" });
			default:
				res.writeHead(404);
				res.end();
		}
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const addr = server.address();
	if (!addr || typeof addr === "string") throw new Error("Expected a TCP address");
	process.env.PI_TELEGRAM_API_URL = `http://127.0.0.1:${addr.port}`;
	const root = fileURLToPath(new URL("../", import.meta.url));
	const plugin = await mkdtemp(join(tmpdir(), "telegram-plugin-"));
	for (const name of await readdir(root))
		if ((/\.(ts|tsx|json|md)$/.test(name) && name !== "package-lock.json") || name === "telegram")
			await cp(join(root, name), join(plugin, name), { recursive: true });
	let id = 0;
	return {
		plugin,
		posted,
		files,
		message(m: Omit<Message, "message_id">) {
			const message_id = ++id;
			updates.push({ update_id: id, message: { message_id, ...m } });
			return message_id;
		},
		member(status: string) {
			updates.push({ update_id: ++id, my_chat_member: { chat: group, new_chat_member: { status } } });
		},
		async waitFor(count: number) {
			const deadline = Date.now() + 20000;
			while (posted.length < count) {
				if (Date.now() > deadline) throw new Error(`Waiting for post ${count}, got ${JSON.stringify(posted)}`);
				await sleep(20);
			}
			return posted[count - 1];
		},
		async close() {
			server.close();
			server.closeAllConnections();
			delete process.env.PI_TELEGRAM_API_URL;
			await rm(plugin, { recursive: true, force: true });
		},
	};
}
