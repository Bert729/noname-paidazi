import { execFile } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
const port = Number(process.env.PAIDAZI_PORT || 8094);
const url = "http://127.0.0.1:" + port;
async function running() {
	try {
		return (await (await fetch(url + "/_paidazi", { signal: AbortSignal.timeout(1200) })).text()) === "paidazi-local";
	} catch {
		return false;
	}
}
if (process.argv[2] === "stop") {
	if (await running()) await fetch(url + "/_paidazi", { method: "POST", headers: { "x-paidazi-stop": "1" } });
	console.log("牌搭子已停止。");
} else {
	let host;
	if (!(await running())) {
		({ server: host } = await import("./server.js"));
		for (let i = 0; i < 12 && !(await running()); i++) await delay(150);
		if (!(await running())) throw Error("启动失败，请检查本机端口。");
	}
	if (port === 8094) {
		const { ensureGame } = await import("../../../../scripts/local-game.js");
		const owned = await ensureGame();
		if (owned && host) host.once("close", () => owned.close());
		else if (owned) {
			// 仅关闭本次启动的本体，不干扰单独运行的 8089 房间。
			const timer = setInterval(async () => {
				if (!(await running())) {
					clearInterval(timer);
					await owned.close();
				}
			}, 3000);
			timer.unref();
		}
	}
	const entry = port !== 8094 ? url : process.argv[2] === "join" ? "http://127.0.0.1:8096/" : "http://localhost:8089/index.html#modes=1";
	if (process.argv[2] !== "serve") execFile("rundll32.exe", ["url.dll,FileProtocolHandler", entry], { windowsHide: true });
}
