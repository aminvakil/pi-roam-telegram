// Files are read on the agent's machine. Only the server knows the token and destination.
import { obj, opt, str } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { FILE_BYTES_MAX, TelegramRelay } from "./own.ts";

export const SEND_DESCRIPTION =
	"Telegram: send a file from your machine to the chat you answer in (bridged sessions only).";
export const SEND_INSTRUCTIONS =
	"In a session bridged to Telegram, send_file({ path, message? }) posts a file up to 50 MiB in this chat. Your final answer is posted as usual.";

export function sendFileTool() {
	return defineTool({
		name: "send-file",
		description:
			"Posts the file at path (a full path on your machine) to this Telegram chat with an optional caption.",
		parameters: obj({ path: str({ min: 1 }), message: opt(str({ max: 1024 })) }),
		structuredOutputSchema: obj({ chat: str() }),
		execute: async ({ path, message }, api, context) => {
			const env = api.env;
			if (env === undefined) throw new Error("telegram: you work on no machine, so there is no file to send");
			const info = await env.fileInfo(path, context);
			if (!info.ok) throw new Error(`telegram: ${path}: ${info.error.message}`);
			if (info.value.size > FILE_BYTES_MAX)
				throw new Error(`telegram: ${path} is larger than ${FILE_BYTES_MAX / 1048576} MiB`);
			const read = await env.readBinaryFile(path, context);
			if (!read.ok) throw new Error(`telegram: ${path}: ${read.error.message}`);
			const name = path.split(/[\\/]/).at(-1) || "file";
			const sent = await chord(async (ctx) => {
				const principal = ctx.principal;
				if (principal?.kind !== "worker") throw new Error("telegram: not a session's worker");
				const relay = await ctx.get(TelegramRelay, { session: principal.session });
				return relay.sendFile(
					{
						name,
						data: read.value,
						...(message === undefined ? {} : { text: message }),
					},
					ctx,
				);
			}, context);
			return answered(sent);
		},
	});
}
