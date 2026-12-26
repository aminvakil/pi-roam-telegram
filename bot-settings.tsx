// The guided setup, chat switches and session links live in the bot's native Settings.
import { Button, ButtonLink, Card, Heading, Input, Stack, Text } from "@earendil-works/elanor-react";
import {
	ActionRow,
	ErrorLine,
	RowHeading,
	RowList,
	SwitchRow,
	type ThingSettingsProps,
	useAction,
	useLinks,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { BotKind } from "./contract.ts";
import { messages } from "./messages.ts";

export const SETTINGS_READ = ["status", "token", "enabled", "chats"] as const;
export const STATUS_READ = ["status"] as const;

export function BotSettings({ held, readOnly }: ThingSettingsProps<typeof BotKind, typeof SETTINGS_READ>) {
	const { status, token, enabled, chats } = held.data;
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	const links = useLinks();
	const { t } = useMessages(messages);
	const [typed, setTyped] = useState("");
	const [user, setUser] = useState<string>();
	const [replace, setReplace] = useState(false);
	const current = chats.find((c) => !c.chat.startsWith("-"))?.chat ?? "";
	const owner = (user ?? current).trim();
	const valid = /^([1-9]\d{0,15})?$/.test(owner);
	const save = () => {
		if (!edit || !typed.trim() || !valid || action.pending) return;
		void action.run(async (ctx) => {
			await edit.setToken({ token: typed.trim(), user: owner }, ctx);
			setTyped("");
			setUser(undefined);
			setReplace(false);
		});
	};
	const form = (
		<Stack gap="small" align="start">
			<Text>{t("credentials")}</Text>
			<Input
				type="password"
				autoComplete="off"
				aria-label={t("tokenPlaceholder")}
				placeholder={t("tokenPlaceholder")}
				value={typed}
				onChange={(e) => setTyped(e.currentTarget.value)}
				data-telegram-token=""
			/>
			<Input
				inputMode="numeric"
				aria-label={t("userPlaceholder")}
				placeholder={t("userPlaceholder")}
				value={user ?? current}
				onChange={(e) => setUser(e.currentTarget.value)}
				onKeyDown={(e) => {
					if (e.key === "Enter") save();
				}}
				data-telegram-user=""
			/>
			{!valid && <Text>{t("invalidId")}</Text>}
			<Button
				hierarchy="primary"
				pending={action.pending}
				disabled={!typed.trim() || !valid}
				onClick={save}
				data-telegram-save=""
			>
				{t("saveToken")}
			</Button>
		</Stack>
	);
	const on = chats.some((c) => c.on);
	const step = status.kind === "connected" ? (on ? "ready" : chats.length ? "choose" : "invite") : status.kind;
	const next = () => {
		if (!edit) return;
		if (!token)
			return (
				<>
					<Heading level={3} size={5}>
						{t("setupTitle")}
					</Heading>
					<Text>{t("setupIntro")}</Text>
					<ButtonLink
						hierarchy="secondary"
						href="https://t.me/BotFather"
						target="_blank"
						rel="noopener noreferrer"
					>
						{t("openBotFather")}
					</ButtonLink>
					{form}
				</>
			);
		if (!enabled)
			return (
				<>
					<Heading level={3} size={5}>
						{t("offTitle")}
					</Heading>
					<Button onClick={() => void action.run((ctx) => edit.setEnabled({ enabled: true }, ctx))}>
						{t("switchOn")}
					</Button>
				</>
			);
		if (status.kind === "failed")
			return (
				<>
					<Heading level={3} size={5}>
						{t("failedTitle")}
					</Heading>
					<Text>{status.detail}</Text>
					{form}
				</>
			);
		if (status.kind !== "connected")
			return (
				<Heading level={3} size={5}>
					{t("connectingTitle")}
				</Heading>
			);
		const url = `https://t.me/${status.username}`;
		return (
			<>
				<Heading level={3} size={5}>
					{on ? t("readyTitle") : chats.length ? t("chooseTitle") : t("inviteTitle")}
				</Heading>
				<Text>{on ? t("readyBody") : chats.length ? t("chooseBody") : t("inviteBody", status.username)}</Text>
				{status.privacy && <Text>{t("privacy", status.username)}</Text>}
				<Stack direction="row" gap="small" wrap="wrap">
					{current && (
						<ButtonLink hierarchy="secondary" href={url} target="_blank" rel="noopener noreferrer">
							{t("openBot")}
						</ButtonLink>
					)}
					<ButtonLink
						hierarchy="secondary"
						href={`${url}?startgroup=true`}
						target="_blank"
						rel="noopener noreferrer"
					>
						{t("invite")}
					</ButtonLink>
				</Stack>
			</>
		);
	};
	return (
		<Stack align="stretch" gap="medium">
			{edit && (
				<Card data-telegram-step={step}>
					<Stack gap="small" align="start">
						{next()}
					</Stack>
				</Card>
			)}
			{chats.length > 0 && (
				<div>
					<RowHeading>{t("chats")}</RowHeading>
					{chats.some((c) => c.chat.startsWith("-")) && <Text>{t("warning")}</Text>}
					<RowList>
						{chats.map((c) => (
							<SwitchRow
								key={c.chat}
								checked={c.on}
								disabled={!edit}
								label={c.chat.startsWith("-") ? c.name : t("privateChat")}
								description={c.chat}
								data={{ "data-telegram-chat": c.chat, "data-on": String(c.on) }}
								{...(c.session ? { href: links.href({ kind: "workspace", workspace: c.session }) } : {})}
								{...(edit
									? {
											onChange: (on: boolean) =>
												void action.overlap((ctx) => edit.switchChat({ chat: c.chat, on }, ctx)),
										}
									: {})}
							/>
						))}
					</RowList>
				</div>
			)}
			{token && (
				<div>
					<RowHeading>{t("bot")}</RowHeading>
					<RowList>
						<ValueRow label={t("token")} value={t("tokenSaved")} />
						{edit && status.kind !== "failed" && (
							<ActionRow label={t("replaceToken")} onChoose={() => setReplace(!replace)} />
						)}
						{edit && (
							<ActionRow
								danger
								label={t("removeToken")}
								disabled={action.pending}
								onChoose={() => void action.run((ctx) => edit.removeToken({}, ctx))}
							/>
						)}
						<SwitchRow
							checked={enabled}
							disabled={!edit || action.pending}
							label={t("enabled")}
							description={t("enabledHint")}
							{...(edit
								? {
										onChange: (enabled: boolean) =>
											void action.run((ctx) => edit.setEnabled({ enabled }, ctx)),
									}
								: {})}
						/>
					</RowList>
					{edit && replace && status.kind !== "failed" && (
						<Stack gap="small">
							<Text>{t("replaceHint")}</Text>
							{form}
						</Stack>
					)}
				</div>
			)}
			<ErrorLine text={action.error} />
		</Stack>
	);
}

export function BotStatusLine({ held }: ThingSettingsProps<typeof BotKind, typeof STATUS_READ>) {
	const { status } = held.data;
	const { t } = useMessages(messages);
	switch (status.kind) {
		case "off":
			return <Text>{t("statusOff")}</Text>;
		case "no-token":
			return <Text>{t("statusNoToken")}</Text>;
		case "connecting":
			return <Text>{t("statusConnecting")}</Text>;
		case "connected":
			return <Text>{t("statusConnected", status.username)}</Text>;
		case "failed":
			return <Text>{status.detail}</Text>;
	}
}
