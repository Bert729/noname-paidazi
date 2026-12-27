// 好友端没有房主路由或文件代理，只按打包时写入的资源表提供只读的本地界面。
import { URL } from "node:url";
import process from "node:process";
import console from "node:console";
const { fetch, AbortSignal } = globalThis;
import { createServer } from "node:http";
import { createReadStream, readFileSync } from "node:fs";
import { execFile } from "node:child_process";
const { version, policy, files } = JSON.parse(readFileSync(new URL("index.json", import.meta.url), "utf8"));
const assets = new URL("resources.pd", import.meta.url);
const host = "127.0.0.1:8096";
const url = "http://" + host;
const open = () => {
	if (process.argv[2] !== "serve") execFile("rundll32.exe", ["url.dll,FileProtocolHandler", url], { windowsHide: true });
};
const server = createServer((req, res) => {
	const path = req.url.split("?")[0];
	if (req.method !== "GET" || req.headers.host !== host || (req.headers.origin && req.headers.origin !== url)) {
		res.writeHead(403).end();
		return;
	}
	if (path === "/version") {
		res.end(version);
		return;
	}
	if (path === "/favicon.ico") {
		res.writeHead(204).end();
		return;
	}
	if (!Object.hasOwn(files, path)) {
		res.writeHead(404).end();
		return;
	}
	const [start, size, mime] = files[path];
	res.setHeader("Content-Security-Policy", path === "/arena" ? policy : "default-src 'self'; connect-src 'self' ws: wss:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
	res.setHeader("Referrer-Policy", "no-referrer");
	res.setHeader("X-Content-Type-Options", "nosniff");
	res.writeHead(200, { "Content-Type": mime, "Content-Length": size, "Cache-Control": "no-store" });
	if (!size) return res.end();
	const stream = createReadStream(assets, { start, end: start + size - 1 });
	stream.once("error", () => res.destroy());
	res.once("close", () => stream.destroy());
	stream.pipe(res);
});
server.once("error", async e => {
	if (
		e.code === "EADDRINUSE" &&
		(await fetch(url + "/version", { signal: AbortSignal.timeout(1500), redirect: "error" })
			.then(r => r.text())
			.catch(() => "")) === version
	) {
		open();
		return;
	}
	console.error("本地 8096 端口已占用。请先关闭旧版好友端窗口，再启动新版本。");
	process.exitCode = 1;
});
server.listen(8096, "127.0.0.1", () => {
	console.log("牌搭子 · 好友端 " + version + "\n" + url + "\n请保持此窗口开启，关闭窗口即可退出。");
	open();
});
