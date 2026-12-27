import { exec } from "node:child_process";
import { once } from "node:events";
import { access } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import createApp from "../packages/fs/dist/index.js";

const port = 8089;
const url = `http://localhost:${port}`;
const dirname = fileURLToPath(new URL("../dist/", import.meta.url));
const command = process.argv[2];
const statusPath = "/__local/noname";
const localHosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`]);

async function running() {
	try {
		const res = await fetch(url + statusPath, { signal: AbortSignal.timeout(2000) });
		return res.ok && (await res.text()) === "noname-local";
	} catch {
		return false;
	}
}

async function serve() {
	await access(new URL("../dist/index.html", import.meta.url));
	const app = createApp({ dirname, port, server: true });
	// 文件服务含读写接口，禁止其他站点借浏览器调用。
	app.addHook("onRequest", async (req, reply) => {
		const { host, origin, "sec-fetch-site": site } = req.headers;
		const entry = req.url === "/" || req.url === "/index.html";
		const external = site && site !== "same-origin" && site !== "none";
		if (!localHosts.has(host) || (origin && origin !== `http://${host}`) || (!entry && external)) {
			return reply.code(403).send("Forbidden");
		}
	});
	app.get(statusPath, async () => "noname-local");
	app.post(statusPath + "/stop", async (req, reply) => {
		if (req.headers["x-noname-stop"] !== "1" || req.headers.origin || req.headers["sec-fetch-site"]) {
			return reply.code(403).send("Forbidden");
		}
		reply.raw.once("finish", () => app.close());
		return "OK";
	});
	await once(app.server, "listening", { signal: AbortSignal.timeout(8000) });
	return app;
}

export async function ensureGame() {
	if (!(await running())) return serve();
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
	if (command === "stop") {
		if (await running()) {
			const res = await fetch(url + statusPath + "/stop", { method: "POST", headers: { "x-noname-stop": "1" } });
			if (!res.ok || (await res.text()) !== "OK") throw new Error("停止服务失败");
		}
		console.log("无名杀本地服务已停止。");
	} else {
		await ensureGame();
		console.log(`无名杀已启动，访问 ${url}/`);
		if (command === "open") exec(`start "" "${url}/"`);
	}
}
