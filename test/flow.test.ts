// The native Settings page, from a new bot to a group switched on.
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { openPage, owner } from "@earendil-works/pi-roam/v1/testing";
import { BotKind } from "../contract.ts";
import { ann, group, startTelegram, TOKEN } from "./fake-telegram.ts";

const SHOTS = process.env.TELEGRAM_SHOTS;
const BROWSER = { timeout: 120000, skip: process.env.CHROMIUM_BIN === undefined ? "no CHROMIUM_BIN" : false };
it("sets up a bot, discovers a group and enables it", BROWSER, async (t) => {
	const tg = await startTelegram();
	t.after(() => tg.close());
	const page = await openPage(
		{
			plugins: [tg.plugin],
			as: (server, ctx) => owner(server, ctx),
			viewport: { width: 1100, height: 1500, phone: false },
		},
		context,
	);
	const b = page.browser;
	const shot = async (name: string) => {
		if (SHOTS !== undefined) await b.screenshot(join(SHOTS, `${name}.png`));
	};
	try {
		const t = page.server;
		const pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		const bot = await t.host.root(
			async (ctx) =>
				(
					await makeThing(
						await ctx.get(Things, {}),
						BotKind,
						{ workspace: pi, name: "Telegram bot", input: {}, by: { kind: "person", person: page.as.person } },
						ctx,
					)
				).thing,
			context,
		);
		await page.open(`/w/${pi}/t/${bot}/settings`);

		await b.wait(`document.querySelector('[data-telegram-step="no-token"]') !== null`);
		await shot("setup");
		await b.type("[data-telegram-token]", TOKEN);
		await b.type("[data-telegram-user]", String(ann.id));
		await b.click("[data-telegram-save]");
		await b.wait(`document.querySelector('[data-telegram-step="ready"]') !== null`);
		tg.member("member");
		const row = `[data-telegram-chat="${group.id}"]`;
		await b.wait(`document.querySelector('${row}[data-on="false"]') !== null`);
		await b.click(row);
		await b.wait(`document.querySelector('${row}[data-on="true"]') !== null`);
		await shot("enabled");
	} finally {
		await page.close(context);
	}
});
