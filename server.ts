import {
	type Admission,
	allow,
	constant,
	defineFacet,
	deny,
	invalid,
	type PiRoamPrincipal,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { serveBridge } from "./bridge.ts";
import { BotKind } from "./contract.ts";
import { TelegramBridge } from "./own.server.ts";
import { TelegramRelay } from "./own.ts";

const OWN_WORKER: Admission<Record<string, never>> = allow({});
const NOT_OWN: Admission<never> = deny("telegram: a session's own worker only");

export default defineFacet((host) => {
	serveBridge(host);
	host.serve(
		TelegramRelay,
		({ session }, _principal, _admitted, self) => {
			const bridge = self.get(TelegramBridge, {});
			return {
				bridge: self.derive([bridge.sessions], ([sessions]) => sessions[session] ?? null),
				ended: (end, ctx) => bridge.ended({ session, end }, ctx),
				sendFile: (file, ctx) => bridge.sendFile({ session, ...file }, ctx),
			};
		},
		{
			admit: ({ session }: { readonly session: SessionId }, principal: PiRoamPrincipal) =>
				constant(principal.kind === "worker" && principal.session === session ? OWN_WORKER : NOT_OWN),
		},
	);

	thingServer(host, BotKind, {
		implement: ({ thing: bot, self }) => {
			const bridge = self.get(TelegramBridge, {});
			return {
				status: () => self.derive([bridge.bots], ([bots]) => bots[bot]?.status ?? ({ kind: "no-token" } as const)),
				token: () => self.derive([bridge.bots], ([bots]) => bots[bot]?.token ?? false),
				enabled: () => self.derive([bridge.bots], ([bots]) => bots[bot]?.enabled ?? true),
				chats: () => self.derive([bridge.bots], ([bots]) => bots[bot]?.chats ?? []),
				setToken: (args, ctx) => bridge.setToken({ bot, ...args }, ctx),
				removeToken: (_, ctx) => bridge.removeToken({ bot }, ctx),
				setEnabled: (args, ctx) => bridge.setEnabled({ bot, ...args }, ctx),
				switchChat: (args, ctx) => bridge.switchChat({ bot, ...args }, ctx),
			};
		},
		making: async ({ thing, workspace, by }, ctx) => {
			if (by.kind !== "person") throw invalid("args", "telegram: only a person can make a bot");
			await (await ctx.get(TelegramBridge, {})).made({ bot: thing, workspace, owner: by.person }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(TelegramBridge, {})).clear({ bot: thing }, ctx);
		},
	});
});
