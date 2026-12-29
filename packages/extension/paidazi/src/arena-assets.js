import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, extname, resolve, sep, relative } from "node:path";
import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { gzip, brotliCompress, constants } from "node:zlib";
import { build } from "esbuild";
import { dist, heroes } from "./engine.js";
import { catalog, characters, portraitFile } from "./roster.js";
import { poolVersion } from "../../../../apps/core/noname/init/poolUpdate.js";

const compress = promisify(gzip);
const brotli = promisify(brotliCompress);
const cached = new Map();
const originalMap = readFileSync(join(dist, "index.html"), "utf8")
	.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]
	.replaceAll("\r\n", "\n");
const { imports } = JSON.parse(originalMap);
// 原生的模式、卡包用 importmap 访问同一个游戏实例。
const map = JSON.stringify({ imports: { ...imports, noname: "/arena.js" } });
let bundled;
async function bundle() {
	const result = await build({
		stdin: { contents: (await readFile(new URL("arena.js", import.meta.url), "utf8")) + '\nexport * from "/noname.js";', resolveDir: dist, sourcefile: "paidazi.js" },
		format: "esm",
		external: ["os", "ws"],
		platform: "browser",
		target: "esnext",
		bundle: true,
		write: false,
		charset: "utf8",
		minifyWhitespace: true,
		logLevel: "silent",
		plugins: [
			{
				name: "paidazi-dist",
				setup(b) {
					// 代码编辑器的按需依赖留在独立文件，牌局不打开编辑器。
					b.onResolve({ filter: /node_modules/ }, args => {
						if (args.kind !== "dynamic-import" || !args.importer.endsWith("editor.js")) return;
						const file = resolve(args.resolveDir, args.path);
						if (file.startsWith(dist + sep)) return { path: "/" + relative(dist, file).split(sep).join("/"), external: true };
					});
					b.onResolve({ filter: /^\/|^(noname|dedent|vue|pinyin-pro)$/ }, args => ({ path: join(dist, imports[args.path] || args.path) }));
					// 沙盒以当前模块为基准加载独立子页面，打包时保留原始相对路径。
					b.onLoad({ filter: /initRealms\.js$/ }, async args => ({ contents: (await readFile(args.path, "utf8")).replaceAll("import.meta.url", 'new URL("/noname/util/sandbox/initRealms.js",location.href).href') }));
					// 构建后的 Vite 依赖都在同一文件，不再逐个预取模块。
					b.onLoad({ filter: /preload-helper\.js$/ }, () => ({ contents: "export const __vitePreload = load => load();" }));
				},
			},
		],
	});
	return Buffer.from(result.outputFiles[0].contents);
}
const hash = createHash("sha256").update(map).digest("base64");

const markup = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>无名杀 · 联机</title><script type="importmap">' + map + '</script><link rel="stylesheet" href="/arena.css"><script type="module" src="/arena.js"></script></head><body></body></html>';
const config = JSON.parse(readFileSync(join(dist, "game/config.json"), "utf8"));
// 客户端加载与主机相同的武将和跨包技能，选将范围只由房主下发。
const modes = { identity: "身份", versus: "对抗", doudizhu: "斗地主", single: "单挑" };
// 访客只渲染房主下发的可选项，不能用本机默认禁将覆盖它们。
config.localEditablePools = poolVersion;
for (const mode of Object.keys(modes)) config[mode + "_banned"] = [];
export const onlinePacks = [...characters.map(name => "/character/" + name + ".js"), ...Object.keys(modes).map(name => "/mode/" + name + ".js")];
// 部分武将直接引用同名国战版本的立绘。
export const sharedPortraits = new Set(Object.values(catalog.portraits).map(file => "/image/character/" + file));
sharedPortraits.add("/image/character/hidden_image.jpg");
Object.assign(config, { show_splash: "off", new_tutorial: true, mode: "identity", cards: ["standard", "extra"], characters, localTaoPackSeen: true, extension_auto_import: false, extensions: [], plays: [], background_music: "music_off", background_audio: false, background_speak: false, confirm_exit: false, auto_check_update: false, card_style: "default", totouched: true, toscrolled: true, touchscreen: false, enable_drag: false, auto_confirm: true });
const manifest = readFileSync(join(dist, "game/package.js"), "utf8") + "\nObject.assign(window.noname_package,{character:Object.fromEntries(" + JSON.stringify(characters) + '.map(id=>[id,window.noname_package.character[id]])),card:{standard:"标准",extra:"军争"},mode:' + JSON.stringify(modes) + ",play:{},music:{},font:{}});";
export const types = { ".mp3": "audio/mpeg", ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json", ".jpg": "image/jpeg", ".webp": "image/webp", ".png": "image/png", ".gif": "image/gif", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf" };
// 只映射构建产物中的前端模块和游戏素材。没有通用文件接口或目录列表。
export function publicPath(path) {
	if (onlinePacks.includes(path)) return true;
	if (path.startsWith("/image/character/")) return /^\/image\/character\/[\p{L}\d_]+\.(?:jpg|svg)$/u.test(path);
	if (/^\/audio\/(?:card\/(?:male\/|female\/)?[a-z0-9_]+|effect\/(?:drawx?|recover|discard|equip[1-5]|damage(?:2|_fire|_thunder)?))\.mp3$/.test(path)) return true;
	if (!/^\/[a-zA-Z0-9_@+./~%-]+$/.test(path) || path.includes("..") || path.includes("%")) return false;
	if (/^\/(?:noname|node_modules\/\.pnpm|_virtual)\/.+\.(?:js|css)$/.test(path)) return true;
	if (/^\/(?:noname|mode\/identity|card\/(?:standard|extra)|character\/(?:rank|replace|perfectPairs)|game\/(?:keyWords|update|package|asset|config))\.js$/.test(path)) return true;
	if (/^\/(?:layout|theme|font|image\/(?:card|background|emotion\/throw_emotion|hp|mode|splash|character|group|mark|decoration))\/.+\.(?:woff2?|ttf|css|jpg|png|webp|svg|gif)$/.test(path)) return true;
	return ["/game/config.json", "/game/build-info.json", "/arena", "/arena.js", "/arena.css"].includes(path);
}
export async function source(path) {
	if (path === "/arena") return Buffer.from(markup);
	if (path === "/arena.js")
		return (bundled ??= bundle().catch(err => {
			bundled = null;
			console.error("原生牌桌打包失败", err.message.slice(0, 350));
			throw err;
		}));
	if (path === "/arena.css") return readFile(new URL(path.slice(1), import.meta.url));
	if (path === "/game/config.json") return Buffer.from(JSON.stringify(config));
	if (path === "/game/package.js") return Buffer.from(manifest);
	if (path.startsWith("/image/character/") && !sharedPortraits.has(path)) {
		const id = path.split("/").at(-1).split(".")[0];
		if (Object.hasOwn(heroes, id)) return readFile(join(dist, "image/character", portraitFile(id)));
		if (!/^default_silhouette_(male|female|double)$/.test(id)) throw Error("Unknown portrait");
	}
	const file = resolve(dist, path.slice(1));
	if (!file.startsWith(dist + sep)) throw Error("Invalid asset");
	return readFile(file);
}
export const arenaPolicy = "default-src 'self'; script-src 'self' 'unsafe-eval' 'sha256-" + hash + "'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; frame-ancestors 'self'; base-uri 'none'; object-src 'none'; form-action 'none'";
export async function serveArena(path, req, res) {
	if (!publicPath(path)) return false;
	const mime = path === "/arena" ? "text/html" : types[extname(path)];
	if (!mime) return false;
	if (path === "/arena") res.setHeader("Content-Security-Policy", arenaPolicy);

	const accepted = /^(text|application)/.test(mime) ? req.headers["accept-encoding"] || "" : "";
	const encoding = /\bbr\b/.test(accepted) ? "br" : /\bgzip\b/.test(accepted) ? "gzip" : "";
	const key = path + ":" + encoding;
	let asset = cached.get(key);
	if (!asset) {
		let body = await source(path);
		if (encoding === "br") body = await brotli(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } });
		else if (encoding === "gzip") body = await compress(body, { level: 7 });
		asset = { body, tag: '"' + createHash("sha256").update(body).digest("hex").slice(0, 24) + '"' };
		if (cached.size < 700 && /^(text|application)/.test(mime)) cached.set(key, asset);
	}
	res.setHeader("Vary", "Accept-Encoding");
	res.setHeader("ETag", asset.tag);
	res.setHeader("Cache-Control", path === "/arena" ? "private, no-cache" : /^(text|application)/.test(mime) ? "private, no-cache" : "private, max-age=86400");
	if (req.headers["if-none-match"] === asset.tag) {
		res.writeHead(304);
		res.end();
		return true;
	}
	if (encoding) res.setHeader("Content-Encoding", encoding);
	res.writeHead(200, { "Content-Type": mime, "Content-Length": asset.body.length });
	res.end(asset.body);
	return true;
}
