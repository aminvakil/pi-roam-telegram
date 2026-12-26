// Public configuration of a bot. The token goes to Secrets, never into the bot's view.
import {
	admin,
	arr,
	bool,
	editor,
	type IdOf,
	lit,
	method,
	nul,
	obj,
	SessionId,
	type Static,
	str,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { telegramPlugin } from "./plugin.ts";

export const BotStatus = union([
	obj({ kind: lit("off") }),
	obj({ kind: lit("no-token") }),
	obj({ kind: lit("connecting") }),
	obj({ kind: lit("connected"), username: str(), privacy: bool() }),
	obj({ kind: lit("failed"), detail: str() }),
]);
export type BotStatus = Static<typeof BotStatus>;

export const BotChat = obj({
	chat: str(),
	name: str(),
	on: bool(),
	session: union([SessionId, nul()]),
});
export type BotChat = Static<typeof BotChat>;

export const BotState = {
	status: BotStatus,
	token: bool(),
	enabled: bool(),
	chats: arr(BotChat),
};

export const Credentials = {
	token: str({ min: 1, max: 200 }),
	// Empty disables direct messages. Never enroll the first stranger to contact the bot.
	user: str({ max: 16, pattern: "^([1-9][0-9]*)?$" }),
};

export const BotKind = telegramPlugin.thing("bot", {
	version: 1,
	make: { atLeast: admin, for: "people" },
	placeAtLeast: { people: editor, agents: admin },
	state: BotState,
	methods: {
		setToken: method(obj(Credentials)),
		removeToken: method(obj({})),
		setEnabled: method(obj({ enabled: bool() })),
		switchChat: method(obj({ chat: str(), on: bool() })),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["status", "token", "enabled", "chats"],
			atLeast: viewer,
		},
		edit: {
			label: messages.message("tickEdit"),
			for: "people",
			gives: ["read", "setToken", "removeToken", "setEnabled", "switchChat"],
			atLeast: admin,
		},
	},
});

export type BotId = IdOf<typeof BotKind>;
export const BotId = str<BotId>();
