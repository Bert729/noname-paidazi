import { chromium } from "playwright-core";
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { extname, resolve, sep } from "node:path";

export const root = fileURLToPath(new URL("../../../../", import.meta.url));
export const dist = resolve(root, "dist");
export const table = JSON.parse(readFileSync(resolve(root, "apps/core/noname/init/local-whitelist.json"), "utf8"));
export const heroes = Object.fromEntries(Object.values(table).flatMap(group => Object.entries(group).map(([name, id]) => [id, name])));
const alternate = { re_liubei: "liubei", re_luxun: "luxun", ol_jiangwei: "sp_jiangwei", re_zhaoyun: "sp_zhaoyun" };
export const lordOnly = Object.entries(table.常备主)
	.filter(([label]) => label.includes("仅主"))
	.map(([, id]) => id);
export function checkPool(ids) {
	const families = new Set(ids.map(id => Object.keys(alternate).find(key => alternate[key] === id) || id));
	const ordinary = [...families].filter(id => !lordOnly.includes(id)).length;
	if (families.size < 8 || ordinary < 7) throw Error("将池需满足八个不同武将，其中至少七名可供非主公选择");
	return ordinary;
}
export const browserPath = [process.env.PAIDAZI_BROWSER, ...["PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"].flatMap(key => ["Google/Chrome/Application/chrome.exe", "Microsoft/Edge/Application/msedge.exe"].map(p => resolve(process.env[key] || ".", p))), "/usr/bin/chromium", "/usr/bin/google-chrome"].find(p => p && existsSync(p));
const mime = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json", ".mjs": "text/javascript" };
const origin = "http://engine.localhost";
export async function launchEngine(options, receive, error, progress = () => {}) {
	const browser = await chromium.launch({ executablePath: browserPath, headless: true, chromiumSandbox: true, args: ["--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--mute-audio"] });
	try {
		const page = await browser.newPage({ serviceWorkers: "block", viewport: { width: 1460, height: 880 } });
		page.on("pageerror", e => error(e.message));
		page.on("dialog", async dialog => {
			error(dialog.message().slice(0, 600));
			await dialog.dismiss().catch(() => {});
		});
		if (process.env.PAIDAZI_TRACE)
			page.on("console", msg => {
				if (!msg.text().includes("Failed to load resource")) console.log(msg.text().slice(0, 500));
			});
		const config = JSON.parse(await readFile(resolve(dist, "game/config.json"), "utf8"));
		Object.assign(config, { show_splash: "off", new_tutorial: true, mode: "identity", extensions: [], extension_auto_import: false, auto_confirm: true, auto_skill: false, auto_mark_identity: false, animation: false, game_speed: "vvfast", duration: 10, background_audio: false, background_speak: false, background_music: "music_off", touchscreen: false, show_auto: false, auto_choose: true, confirm_exit: false });
		Object.assign(config.mode_config.identity, { player_number: 8, identity_mode: "normal", double_nei: false, double_character: false, enable_commoner: false, enhance_zhu: false, change_card: "disabled", change_identity: false, free_choose: false, enable_year_limit: false, auto_mark_identity: false, show_identity_on_death: true });
		let loaded = 0;
		const imports = (await readFile(resolve(dist, "index.html"), "utf8")).match(/<script type="importmap">[\s\S]*?<\/script>/)[0];
		// 引擎运行在无网络出口的独立页面，不给访客提供原版文件服务。
		await page.route("**/*", async route => {
			try {
				const url = new URL(route.request().url());
				if (url.origin !== origin) return await route.abort();
				const name = decodeURIComponent(url.pathname.slice(1)) || "index.html";
				if (name === "index.html") return await route.fulfill({ contentType: "text/html", body: '<!doctype html><meta charset="UTF-8">' + imports + '<script type="module" src="/noname/entry.js"></script>' });
				if (name === "checkFile") return await route.fulfill({ json: { success: true, data: url.searchParams.get("fileName") === "noname.js" ? "file" : null } });
				if (name === "getFileList") return await route.fulfill({ json: { success: true, data: { folders: [], files: [] } } });
				const path = resolve(dist, name);
				const type = mime[extname(name)];
				if (!type || !path.startsWith(dist + sep)) return await route.fulfill({ status: 204 });
				const body = name === "preload.js" ? await readFile(new URL("bridge.js", import.meta.url)) : name === "game/config.json" ? JSON.stringify(config) : await readFile(path);
				if (!(++loaded % 50)) progress(loaded);
				await route.fulfill({ contentType: type, body });
			} catch {
				await route.fulfill({ status: 404 }).catch(() => {});
			}
		});
		await page.exposeFunction("paidazi", receive);
		await page.addInitScript(
			data => {
				window.matchSetup = data;
				localStorage.setItem("gplv3_noname_alerted", "true");
			},
			{ ...options, table, alternate, lordOnly }
		);
		await page.goto(origin + "/", { waitUntil: "domcontentloaded", timeout: 45000 });
		return { page, close: () => browser.close() };
	} catch (e) {
		await browser.close();
		throw e;
	}
}
