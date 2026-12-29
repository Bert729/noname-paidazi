import { copyFile, readFile, writeFile, mkdir, open, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join, extname } from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { root, dist, heroes } from "./engine.js";
import { publicPath, source, types, arenaPolicy, onlinePacks, sharedPortraits } from "./arena-assets.js";
import { version } from "./protocol.js";

const dir = join(root, "output", "牌搭子好友端-" + version);
await mkdir(dir, { recursive: true });
const index = { version, policy: arenaPolicy, files: {} };
const file = await open(join(dir, "resources.pd"), "w");
let pos = 0;
async function add(path, data, mime) {
	const buf = Buffer.from(data);
	if (!mime || Object.hasOwn(index.files, path)) throw Error("重复或未知资源 " + path);
	index.files[path] = [pos, buf.length, mime];
	await file.writeFile(buf);
	pos += buf.length;
}
async function include(path) {
	if (!publicPath(path)) throw Error("非客户端资源 " + path);
	await add(path, await source(path), path === "/arena" ? "text/html" : types[extname(path)]);
}
try {
	const html = await readFile(new URL("index.html", import.meta.url), "utf8");
	await add("/", html.replace("<html ", '<html data-client="' + version + '" '), "text/html; charset=utf-8");
	for (const path of ["app.js", "style.css"]) await add("/" + path, await readFile(new URL(path, import.meta.url)), types[extname(path)]);
	const { imports } = JSON.parse((await readFile(join(dist, "index.html"), "utf8")).match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
	for (const path of ["/arena", "/arena.js", "/arena.css", "/game/config.json", "/game/package.js", "/game/update.js", "/game/keyWords.js", "/image/background/ol_bg.jpg", "/character/perfectPairs.js", "/character/rank.js", "/character/replace.js", ...onlinePacks, "/card/standard.js", "/card/extra.js", imports.dedent, imports.vue, imports["pinyin-pro"], "/image/background/zhulin_bg.jpg", "/font/xinwei.woff2", "/font/huangcao.woff2", "/font/suits.woff2", "/font/xiaozhuan.woff2"]) await include(path);
	index.files["/table.jpg"] = index.files["/image/background/zhulin_bg.jpg"];
	for (const sub of ["noname/util/sandbox", "theme", "layout", "image/card", "image/emotion/throw_emotion", "image/mode/identity", "audio/card", "audio/effect"]) {
		for (const name of (await readdir(join(dist, sub), { recursive: true })).sort()) {
			const path = "/" + sub + "/" + name.replaceAll("\\", "/");
			if (types[extname(path)] && publicPath(path)) await include(path);
		}
	}
	for (const id of [...Object.keys(heroes), "default_silhouette_double", "default_silhouette_female", "default_silhouette_male"]) {
		const path = "/image/character/" + id + (/^(bert|tao)_/.test(id) ? ".svg" : ".jpg");
		await include(path);
		index.files[encodeURI(path)] = index.files[path];
		index.files["/hero/" + encodeURIComponent(id)] = index.files[path];
		const voice = join(dist, "audio/die", id + ".mp3");
		await add("/voice/" + encodeURIComponent(id), existsSync(voice) ? await readFile(voice) : Buffer.alloc(0), "audio/mpeg");
	}
	for (const path of sharedPortraits) {
		if (!index.files[path]) await include(path);
		index.files[encodeURI(path)] = index.files[path];
	}
} finally {
	await file.close();
}
await writeFile(join(dir, "index.json"), JSON.stringify(index));
await copyFile(new URL("client.mjs", import.meta.url), join(dir, "client.mjs"));
console.log(version, Object.keys(index.files).length, "个资源", Math.round(pos / 1048576), "MiB");
if (process.argv.includes("--start")) {
	const child = spawn(process.execPath, ["client.mjs"], { cwd: dir, stdio: "inherit" });
	child.on("exit", code => (process.exitCode = code ?? 0));
} else {
	if (process.platform !== "win32" || process.arch !== "x64") throw Error("请在 Windows x64 上制作免安装包");
	await copyFile(process.execPath, join(dir, "node.exe"));
	await copyFile(join(dirname(process.execPath), "LICENSE"), join(dir, "Node-LICENSE.txt"));
	await copyFile(join(root, "LICENSE"), join(dir, "Noname-LICENSE.txt"));
	await writeFile(join(dir, "启动好友端.cmd"), '@echo off\ncd /d "%~dp0"\n".\\node.exe" client.mjs\nif errorlevel 1 pause\n');
	await writeFile(join(dir, "使用说明.txt"), "牌搭子 · 好友端 " + version + "\n解压完整文件夹，双击「启动好友端.cmd」。使用 Chrome 或 Edge 打开 http://127.0.0.1:8096/ 。保持命令窗口开启。\n粘贴房主提供的完整邀请链接（包括 # 后的内容），输入昵称入座。\n重新打开同一浏览器可回座。换设备或地址改变时可让房主生成一次性恢复码。\n对局与 AI 由房主管理，启用模型后聊天和公开牌局可能发送给房主配置的服务。请仅连接信任的房主。\n客户端更新时关闭旧窗口，解压新版后重启，无需自行安装 Node 或提供模型密钥。\n基于本地修改版无名杀 https://github.com/libnoname/noname ，对应代码请向房主索取同步的项目。\n", "utf8");
	const zip = dir + ".zip";
	// Windows 自带 tar 按系统代码页写入中文名，部分解压工具会把启动文件名读成乱码。
	execFileSync(
		"powershell.exe",
		[
			"-NoProfile",
			"-NonInteractive",
			"-Command",
			`$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.IO.Compression
$stream=[IO.File]::Open($env:PAIDAZI_ZIP,[IO.FileMode]::Create)
try {
	$archive=[IO.Compression.ZipArchive]::new($stream,[IO.Compression.ZipArchiveMode]::Create,$true,[Text.Encoding]::UTF8)
	try {
		foreach($name in @('启动好友端.cmd','使用说明.txt','node.exe','Node-LICENSE.txt','Noname-LICENSE.txt','client.mjs','index.json','resources.pd')) {
			[void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,(Join-Path $PWD.Path $name),$name)
		}
	} finally { $archive.Dispose() }
} finally { $stream.Dispose() }`,
		],
		{ cwd: dir, windowsHide: true, env: { ...process.env, PAIDAZI_ZIP: zip } }
	);
	console.log(zip);
}
