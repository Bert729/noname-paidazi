// 同步双方使用的 Windows 客户端。文件按白名单加入，运行记录和本地设置不进入压缩包。
import { createWriteStream, existsSync, readFileSync, readdirSync } from "node:fs";
import { mkdir, rename } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, extname } from "node:path";
import { pipeline } from "node:stream/promises";
import { build } from "esbuild";
import { root, dist } from "./engine.js";
import { version } from "./protocol.js";
import { catalog } from "./roster.js";

if (process.platform !== "win32" || process.arch !== "x64") throw Error("请在 Windows x64 上制作联机包");
if (!existsSync(join(dist, "noname/init/onload/LocalConnect.vue.js"))) throw Error("请先构建带联机入口的无名杀本体");
const require = createRequire(import.meta.url);
const { yazl } = require("playwright-core/lib/zipBundle");
const archive = new yazl.ZipFile();
const patch = new yazl.ZipFile();
const out = join(root, "output");
await mkdir(out, { recursive: true });
const target = join(out, "无名杀-牌搭子联机版.zip");
const tmp = target + "." + process.pid + ".part";
const update = join(out, "牌搭子-联机更新包.zip");
const patchFile = update + "." + process.pid + ".part";
const patched = pipeline(patch.outputStream, createWriteStream(patchFile, { flags: "wx" }));
const written = pipeline(archive.outputStream, createWriteStream(tmp, { flags: "wx" }));
const packagePath = "packages/extension/paidazi";
let count = 0;
// 白名单中的新编号需要相应的引擎模块和头像，否则旧完整包更新后无法选出新将。
const rosterFiles = new Set(["apps/core/noname/init/poolUpdate.js", "dist/noname/init/poolUpdate.js", "dist/docs/tiers.html", "dist/character/bert.js", "dist/character/tao.js", "dist/game/config.json", "dist/game/package.js", "dist/mode/identity.js", "dist/mode/guozhan.js", "dist/noname/init/index.js", "dist/noname/init/identityPool.js", "dist/noname/init/localBans.js", "dist/noname/init/local-bans.json.js", "dist/noname/init/local-whitelist.json.js", "dist/noname/library/index.js", "dist/noname/get/index.js", "dist/noname/game/index.js", "dist/noname/ui/create/index.js", "dist/noname/ui/create/menu/pages/characterPackMenu.js"]);
function add(path, from = join(root, path)) {
	if (path.startsWith(packagePath + "/src/") || path === packagePath + "/README.md" || path.endsWith("/local-whitelist.json") || rosterFiles.has(path) || /^dist\/image\/character\/(bert|tao)_\w+\.svg$/.test(path)) patch.addFile(from, path);
	archive.addFile(from, path, { compress: !/[.](?:jpe?g|png|gif|webp|woff2?|mp3)$/i.test(path) });
	count++;
}
function tree(dir, dest, allow = () => true) {
	for (const item of readdirSync(dir, { recursive: true, withFileTypes: true })) {
		if (!item.isFile()) continue;
		const dirName = item.parentPath.slice(dir.length).replaceAll("\\", "/");
		const sub = (dirName + "/" + item.name).slice(1);
		if (allow(sub)) add(dest + "/" + sub, join(item.parentPath, item.name));
	}
}
function data(path, content) {
	if (path === "使用说明.txt" || path === packagePath + "/src/catalog.json") patch.addBuffer(Buffer.from(content), path);
	archive.addBuffer(Buffer.from(content), path);
	count++;
}

// 保留真实本体的模式、规则、卡图、角色和字体。只带本地牌局用的语音与操作音效。
for (const folder of ["_virtual", "card", "character", "game", "layout", "mode", "node_modules", "noname", "theme", "font", "image", "extension"]) {
	tree(join(dist, folder), "dist/" + folder, name => /\.(?:js|css|json|jpg|jpeg|gif|png|webp|svg|woff2?|ttf)$/i.test(name));
}
for (const name of ["index.html", "noname.js", "service-worker.js", "jit-test.ts", "identity.jpg", "connect.jpg", "docs/tiers.html"]) add("dist/" + name);
for (const sub of ["card", "die"]) tree(join(dist, "audio", sub), "dist/audio/" + sub, name => extname(name) === ".mp3");
tree(join(dist, "audio/effect"), "dist/audio/effect", name => /^(?:drawx?|discard|recover|damage(?:2|_(?:fire|thunder|ice)2?)?|equip[1-5]|judge|throw_(?:egg|flower|wine|shoe)[12])\.mp3$/.test(name));
for (const name of ["LICENSE", "scripts/local-game.js", "apps/core/noname/init/local-whitelist.json", "apps/core/noname/init/poolUpdate.js", packagePath + "/package.json", packagePath + "/README.md"]) add(name);
tree(join(root, packagePath, "src"), packagePath + "/src", name => /^[a-z-]+\.(?:js|css|mjs|html)$/.test(name));
data("package.json", JSON.stringify({ private: true, type: "module" }));
data(packagePath + "/src/catalog.json", JSON.stringify(catalog));
add("runtime/node.exe", process.execPath);
add("runtime/Node-LICENSE.txt", join(dirname(process.execPath), "LICENSE"));
for (const name of ["playwright-core", "ws", "esbuild", "@esbuild/win32-x64"]) {
	const resolve = name.startsWith("@esbuild/") ? createRequire(require.resolve("esbuild")) : require;
	const path = dirname(resolve.resolve(name + "/package.json"));
	tree(path, packagePath + "/node_modules/" + name, file => !file.startsWith("node_modules/"));
}
const bundle = await build({ entryPoints: [join(root, "packages/fs/dist/index.js")], bundle: true, platform: "node", format: "cjs", write: false, legalComments: "inline", logLevel: "silent" });
data("packages/fs/dist/local.cjs", bundle.outputFiles[0].contents);
data("packages/fs/dist/index.js", 'import fs from "./local.cjs";export default fs.default;');
const keyPath = join(out, "paidazi/localhost-run.known_hosts");
if (existsSync(keyPath)) {
	const key = readFileSync(keyPath, "utf8").trim();
	if (/^localhost\.run ssh-ed25519 [a-zA-Z0-9+/=]+$/.test(key)) data("output/paidazi/localhost-run.known_hosts", key + "\n");
}
if (existsSync(join(out, "tools/cloudflared.exe"))) add("output/tools/cloudflared.exe");
data("启动牌搭子.cmd", readFileSync(join(root, "启动牌搭子.cmd"), "utf8").replace("node packages", '"runtime\\node.exe" packages').replace(/\r?\n/g, "\r\n"));
data("工具/停止牌搭子.cmd", readFileSync(join(root, "工具/停止牌搭子.cmd"), "utf8").replace("node packages", '"runtime\\node.exe" packages').replace(/\r?\n/g, "\r\n"));
data("使用说明.txt", "\uFEFF无名杀 · 牌搭子　" + version + "\r\n\r\n双方都解压到自己的电脑，双击「启动牌搭子.cmd」，请保留窗口。需要 Windows x64 和 Chrome 或 Edge。\r\n点「联机」，房主选「做主机」，创建房间，开启公网或局域网邀请，复制链接给好友。\r\n好友选「加入房间」，粘贴完整邀请（包括 # 后的内容），输入昵称，入座并准备。\r\n只连接信任的房主。启用模型时，公开牌局和聊天会发送给房主选用的服务。请勿转发本地设置。\r\n如需退出，可运行「工具」中的停止牌搭子。\r\n项目基于 https://github.com/libnoname/noname ，修改版源码与更新说明见 https://github.com/Bert729/noname-paidazi 。\r\n");
patch.addBuffer(Buffer.from("\uFEFF牌搭子 " + version + "\r\n仅适用于已安装「无名杀-牌搭子联机版」的 Windows 电脑。旧轻量好友端需要换完整包。\r\n请先运行原目录的「工具/停止牌搭子.cmd」，结束旧服务。将本包解压到原启动牌搭子.cmd 所在目录，合并 apps、packages、dist 并覆盖同名文件，然后重新启动。房主需要重新填写手动输入的模型密钥。\r\n"), "更新说明.txt");
patch.end();
archive.end();
await Promise.all([written, patched]);
await rename(patchFile, update);
await rename(tmp, target);
console.log(version, count, "个文件", target);
