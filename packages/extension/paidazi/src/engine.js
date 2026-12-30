import { chromium } from "playwright-core";
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { extname, resolve, sep } from "node:path";
import { catalog, characters } from "./roster.js";
import { poolVersion } from "../../../../apps/core/noname/init/poolUpdate.js";

// 每种模式的第一项为默认入口，空字符串表示纯真人桌。
export const formats = {
	identity: { id: "identity", aiOptions: ["native", "configured"], name: "军争八人", size: 8, roles: { zhu: "主公", fan: "反贼", zhong: "忠臣", nei: "内奸" }, hint: "真人局每局随机排座。主公先选，其余七人同时暗选。" },
	doudizhu: { id: "doudizhu", aiOptions: ["", "native"], name: "斗地主", size: 3, roles: { zhu: "地主", fan: "农民" }, hint: "欢乐斗地主 · 看将叫地主，地主最多增加三个候选位，获得飞扬和跋扈。" },
	versus: { id: "versus", aiOptions: ["", "native"], name: "2v2", size: 4, roles: { red: "红方", blue: "蓝方" }, hint: "一四对二三 · 首位首轮少摸一张，四号位起手多一张。" },
	single: { id: "single", aiOptions: [""], name: "单挑 SOLO", size: 2, roles: { zhu: "先手", fan: "后手" }, hint: "点将单挑 · 随机先手，双方各选一将，同时亮将，一局定胜负。" },
};
export const root = fileURLToPath(new URL("../../../../", import.meta.url));
export const dist = resolve(root, "dist");
export const table = JSON.parse(readFileSync(resolve(root, "apps/core/noname/init/local-whitelist.json"), "utf8"));
export const reference = Object.values(table)
	.flatMap(group => Object.values(group))
	.filter(id => Object.hasOwn(catalog.names, id));
export const heroes = catalog.names;
const alternate = { re_liubei: "liubei", re_luxun: "luxun", ol_jiangwei: "sp_jiangwei", re_zhaoyun: "sp_zhaoyun" };
export const lordOnly = Object.entries(table.常备主)
	.filter(([label]) => label.includes("仅主"))
	.map(([, id]) => id);
export function checkPool(ids, format, contest) {
	if (!contest) {
		if (ids.length < format.size) throw Error(format.name + "至少需要 " + format.size + " 名武将，请在将池中补充");
		return ids.length;
	}
	const families = new Set(ids.map(id => Object.keys(alternate).find(key => alternate[key] === id) || id));
	const ordinary = [...families].filter(id => !lordOnly.includes(id)).length;
	if (format.id !== "identity") {
		if (ordinary < format.size) throw Error(format.name + "至少需要 " + format.size + " 组非仅主武将");
		return ordinary;
	}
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
		config.characters = characters;
		// 取将类技能也要遵循房主选择，不能在隔离引擎里再次套用默认名单。
		const selected = new Set(options.pool);
		config.localEditablePools = poolVersion;
		config[options.format.id + "_banned"] = Object.keys(heroes).filter(id => !selected.has(id));
		// 隔离页不打开单机录像菜单，未初始化其录像索引。复盘由房间统一记录。
		Object.assign(config, { video: "0", show_splash: "off", new_tutorial: true, mode: options.format.id, extensions: [], extension_auto_import: false, auto_confirm: true, auto_skill: false, auto_mark_identity: false, animation: false, game_speed: "vvfast", duration: 10, background_audio: false, background_speak: false, background_music: "music_off", touchscreen: false, show_auto: false, auto_choose: true, confirm_exit: false });
		Object.assign(config.mode_config.identity, { player_number: 8, identity_mode: "normal", double_nei: false, double_character: false, enable_commoner: false, enhance_zhu: false, change_card: "disabled", change_identity: false, free_choose: false, enable_year_limit: false, auto_mark_identity: false, show_identity_on_death: true });
		for (const [key, values] of Object.entries({
			doudizhu: { doudizhu_mode: "huanle", change_card: "disabled", feiyang_version: "online", enhance_dizhu: "off", enhance_nongmin: "online" },
			versus: { versus_mode: "two", two_assign: false, two_phaseswap: false, replace_handcard_two: true, replace_two: false },
			single: { single_mode: "dianjiang", single_control: false, double_character: false },
		}))
			Object.assign((config.mode_config[key] ??= {}), values);
		// 多个座位共用同一引擎。阵亡后的单机按钮会残留到下一位摸牌，不能让它成为自动执行的唯一操作。
		Object.assign(config.mode_config[options.format.id], { dierestart: false, continue_game: false, revive: false });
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
			{ ...options, table, alternate: options.contest ? alternate : {}, lordOnly: options.contest ? lordOnly : [] }
		);
		await page.goto(origin + "/", { waitUntil: "domcontentloaded", timeout: 45000 });
		return { page, close: () => browser.close() };
	} catch (e) {
		await browser.close();
		throw e;
	}
}
