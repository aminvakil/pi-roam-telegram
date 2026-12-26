import { bool, map, method, obj, PersonId, SessionId, str, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { BotId, BotState, Credentials } from "./contract.ts";
import { Bridge, FileFields, RunEnded } from "./own.ts";
import { telegramPlugin } from "./plugin.ts";

export const TelegramBridge = telegramPlugin.local("bridge", {
	version: 1,
	params: {},
	members: {
		bots: map(obj(BotState)),
		sessions: map(Bridge),
		made: method(obj({ bot: BotId, workspace: WorkspaceId, owner: PersonId })),
		setToken: method(obj({ bot: BotId, ...Credentials })),
		removeToken: method(obj({ bot: BotId })),
		setEnabled: method(obj({ bot: BotId, enabled: bool() })),
		switchChat: method(obj({ bot: BotId, chat: str(), on: bool() })),
		clear: method(obj({ bot: BotId })),
		ended: method(obj({ session: SessionId, end: RunEnded })),
		sendFile: method(obj({ session: SessionId, ...FileFields }), obj({ chat: str() })),
	},
});
