// Only fields used by the bridge. Telegram identifiers fit in a JS safe integer; store chat ids as strings in Pi.
import { COMMANDS, type Command } from "../own.ts";

export type Chat = {
	id: number;
	type: "private" | "group" | "supergroup" | "channel";
	title?: string;
	is_forum?: boolean;
	is_direct_messages?: boolean;
};
type User = { id: number; first_name: string; last_name?: string; is_bot: boolean };
export type Bot = User & { username: string; can_read_all_group_messages?: boolean };
type Entity = { type: string; offset: number; length: number };
type File = { file_id: string; file_name?: string; file_size?: number };
export type Attachment = File & { name: string };

export type Message = {
	chat: Chat;
	message_id: number;
	from?: User;
	sender_chat?: Chat;
	is_topic_message?: boolean;
	text?: string;
	caption?: string;
	entities?: Entity[];
	caption_entities?: Entity[];
	reply_to_message?: Message;
	quote?: { text: string };
	document?: File;
	photo?: File[];
	video?: File;
	audio?: File;
	voice?: File;
};

export type Update = {
	update_id: number;
	message?: Message;
	my_chat_member?: { chat: Chat; new_chat_member: { status: string } };
};

export function isGroup(chat: Chat): boolean {
	return (chat.type === "group" || chat.type === "supergroup") && !chat.is_forum && !chat.is_direct_messages;
}

function attachmentOf(m: Message): Attachment | undefined {
	const photo = m.photo?.at(-1);
	const file = m.document ?? photo ?? m.video ?? m.audio ?? m.voice;
	if (!file) return undefined;
	const name =
		file.file_name ??
		(photo ? "photo.jpg" : m.video ? "video.mp4" : m.voice ? "voice.ogg" : m.audio ? "audio.mp3" : "file");
	return { ...file, name };
}

function sender(m: Message): string {
	if (m.sender_chat) return m.sender_chat.title ?? "Anonymous admin";
	return [m.from?.first_name, m.from?.last_name].filter(Boolean).join(" ") || "Unknown";
}

export type Input = { author: string; text: string; file?: Attachment; command?: Command };

/** DMs require a matching private row on the server. Groups also need an explicit address or a reply to this bot. */
export function inbound(m: Message, bot: Bot): Input | undefined {
	const dm = m.chat.type === "private";
	if (m.is_topic_message || !m.message_id || (!dm && !isGroup(m.chat))) return;
	if (dm && m.from?.id !== m.chat.id) return;
	// Anonymous group admins post as the group. Never bridge posts from linked channels or other bots.
	if (m.sender_chat ? dm || m.sender_chat.id !== m.chat.id : !m.from || m.from.is_bot) return;
	let text = m.text ?? m.caption ?? "";
	const handle = `@${bot.username.toLowerCase()}`;
	let addressed = dm || m.reply_to_message?.from?.id === bot.id;
	// Entity offsets and string slices are both UTF-16. Work backwards to preserve the earlier offsets.
	for (const entity of (m.entities ?? m.caption_entities ?? []).toReversed()) {
		if (entity.type !== "mention") continue;
		const end = entity.offset + entity.length;
		if (text.slice(entity.offset, end).toLowerCase() === handle) {
			addressed = true;
			text = text.slice(0, entity.offset) + text.slice(end);
		}
	}
	text = text.trim();
	const directed = /^\/(\w+)@(\w+)(?=\s|$)/i.exec(text);
	if (directed) {
		if (`@${directed[2].toLowerCase()}` !== handle) return;
		addressed = true;
		text = `/${directed[1]}${text.slice(directed[0].length)}`;
	}
	if (!addressed) return;
	const file = attachmentOf(m);
	const command = file ? undefined : COMMANDS.find((c) => text.toLowerCase().replace(/^\//, "") === c);
	text = text.replace(/^\/ask(?:\s+|$)/i, "").trim();
	const reply = m.reply_to_message;
	const quote = m.quote?.text ?? reply?.text ?? reply?.caption;
	if (quote && reply && reply.from?.id !== bot.id) text = `[Reply to ${sender(reply)}: ${quote}]\n${text}`.trim();
	if (!text && !file) return;
	return { author: sender(m), text, file, command };
}
