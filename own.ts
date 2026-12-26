// The two directions of the bridge: the session's own worker reports answers and files to the server;
// the server alone asks a worker to run commands and locate its machine.
import {
	bytes,
	lit,
	method,
	nul,
	obj,
	oneOf,
	opt,
	Server,
	Session,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { Location } from "@earendil-works/pi-roam/v1/harness";
import { telegramPlugin } from "./plugin.ts";

export const Bridge = obj({ chat: str(), name: str() });
export type Bridge = Static<typeof Bridge>;

export const RunEnded = union([
	obj({ kind: lit("answer"), text: str() }),
	obj({ kind: lit("quiet") }),
	obj({ kind: lit("failed"), reason: str({ max: 100 }), detail: str({ max: 2000 }) }),
]);
export type RunEnded = Static<typeof RunEnded>;

export const FILE_BYTES_MAX = 50 * 1024 * 1024;
export const FileFields = {
	name: str({ min: 1, max: 300 }),
	data: bytes({ max: FILE_BYTES_MAX }),
	text: opt(str({ max: 1024 })),
};

export const TelegramRelay = telegramPlugin.remote("relay", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { bridge: union([Bridge, nul()]) },
	methods: {
		ended: method(RunEnded),
		sendFile: method(obj(FileFields), obj({ chat: str() })),
	},
});

export const COMMANDS = ["stop", "status", "compact"] as const;
export type Command = (typeof COMMANDS)[number];

export const TelegramWorker = telegramPlugin.remote("worker", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		command: method(obj({ command: oneOf(...COMMANDS) }), obj({ text: str() })),
		location: method(obj({}), union([Location, nul()])),
	},
});
