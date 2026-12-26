import { telegramPlugin } from "./plugin.ts";

export const messages = telegramPlugin.messages({
	en: {
		kindTitle: "Telegram bot",
		tickEdit: "Edit",
		tickRead: "Read",
		statusOff: "Switched off",
		statusNoToken: "Not set up yet",
		statusConnecting: "Connecting to Telegram…",
		statusConnected: (name: string) => `Connected as @${name}`,
		setupTitle: "Set up your Telegram bot",
		setupIntro:
			"Open BotFather in Telegram, send /newbot and follow the prompts. Use a bot that isn't running elsewhere.",
		openBotFather: "Open BotFather",
		credentials:
			"Paste its token. For private messages, enter your numeric Telegram user ID. Leave it blank for groups only.",
		tokenPlaceholder: "Bot token",
		userPlaceholder: "Your Telegram user ID (optional)",
		invalidId: "Use the digits of your Telegram user ID, not a username or bot ID.",
		saveToken: "Save token",
		offTitle: "Your bot is switched off",
		switchOn: "Switch on",
		failedTitle: "Check your bot",
		connectingTitle: "Connecting to Telegram…",
		readyTitle: "All set",
		readyBody:
			"Send the bot a message in an enabled chat. Once it replies, click the chat’s name to open its session.",
		inviteTitle: "Add the bot to a group",
		inviteBody: (name: string) =>
			`Add the bot, then switch the group on below. If it’s already a member, send /ask@${name} hello in the group.`,
		chooseTitle: "Switch on a chat",
		chooseBody:
			"Switch on the chats where the bot should answer. A chat’s name opens its session after the first message.",
		privacy: (name: string) =>
			`With Telegram’s privacy mode on, use /ask@${name} followed by your question, or reply to the bot. For plain @mentions, disable Group Privacy in BotFather and re-add the bot.`,
		openBot: "Open in Telegram",
		invite: "Add to a group",
		chats: "Chats",
		privateChat: "Private chat",
		warning: "Everyone in an enabled group can use the agent and its tools. Only enable groups you trust.",
		bot: "Bot",
		token: "Token",
		tokenSaved: "Saved in Secrets",
		replaceToken: "Replace token",
		replaceHint: "A different bot resets chat links. Existing sessions stay in Pi.",
		removeToken: "Remove token",
		enabled: "Connected to Telegram",
		enabledHint: "Off, the bot goes offline and answers nobody.",
	},
});
