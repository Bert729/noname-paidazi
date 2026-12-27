import { execFileSync, execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
process.chdir(root);
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const stamp = "output/paidazi/build.json";

// 服务可能还承载着一桌正在进行的对局，不能自动结束或原地替换。
async function checkStopped() {
	for (const port of [8094, 8089, 8096]) {
		await new Promise((resolve, reject) => {
			const probe = createServer(socket => socket.destroy());
			probe.once("error", () => reject(Error(`端口 ${port} 不可用。请先结束对局，运行「工具/停止牌搭子.cmd」。如另开了无名杀，也请先停止，再更新。`)));
			probe.listen(port, "127.0.0.1", () => probe.close(resolve));
		});
	}
}

function pnpm(command) {
	let runner = "npx --yes pnpm@10.34.10";
	try {
		if (execSync("pnpm --version", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).startsWith("10.")) runner = "pnpm";
	} catch {
		// 只有 Node.js 的电脑通过 npm 临时使用 pnpm，无需全局安装。
	}
	execSync(runner + " " + command, { stdio: "inherit" });
}

async function prepare() {
	const [major, minor] = process.versions.node.split(".").map(Number);
	if (!(major === 20 && minor >= 19) && !(major === 22 && minor >= 12) && major < 23) throw Error("请安装 Node.js 22.12 或更高版本，推荐 24 LTS。");
	if (!existsSync(".git")) throw Error("请先用 Git 克隆仓库，压缩包目录无法直接拉取。");
	const main = git("branch", "--show-current") === "main";
	if (process.argv.includes("--pull")) {
		if (!main || git("rev-parse", "--abbrev-ref", "@{upstream}") !== "origin/main") throw Error("自动更新仅用于跟踪 origin/main 的 main 分支。");
		if (git("status", "--porcelain", "--untracked-files=no")) throw Error("检测到本地修改，请先保存修改并清理工作区。");
		await checkStopped();
		execFileSync("git", ["pull", "--ff-only"], { stdio: "inherit" });
		return;
	}
	// 开发分支保留手动构建方式。联机扩展直接从源码加载，单独更新它无需重编本体。
	if (!main && existsSync("dist/index.html")) return;
	const projects = ["", "apps/core/", "packages/jit/", "packages/fs/", "packages/extension/paidazi/"];
	const dependencies = [process.versions.node, git("rev-parse", "HEAD:pnpm-workspace.yaml", ...projects.flatMap(dir => ["HEAD:" + dir + "package.json", "HEAD:" + dir + "pnpm-lock.yaml"]))].join("\n");
	const engine = git("rev-parse", "HEAD:apps/core", "HEAD:packages/jit", "HEAD:packages/fs", "HEAD:scripts/build.ts", "HEAD:tsconfig.json");
	const previous = existsSync(stamp) ? JSON.parse(readFileSync(stamp, "utf8")) : {};
	const install = previous.dependencies !== dependencies || !["node_modules/tsx", "packages/extension/paidazi/node_modules/playwright-core", "packages/extension/paidazi/node_modules/ws", "packages/extension/paidazi/node_modules/esbuild"].every(existsSync);
	if (!install && previous.engine === engine && ["dist/index.html", "dist/noname/init/onload/LocalConnect.vue.js", "packages/fs/dist/index.js"].every(existsSync)) return;
	await checkStopped();
	if (install) {
		console.log("正在安装牌搭子依赖…");
		pnpm('--filter "." --filter "noname..." --filter "@noname/paidazi" install --frozen-lockfile --ignore-scripts');
	}
	console.log("正在构建无名杀，首次启动需要一些时间…");
	pnpm("build");
	mkdirSync("output/paidazi", { recursive: true });
	writeFileSync(stamp, JSON.stringify({ dependencies, engine }));
}

prepare().catch(error => {
	console.error(error.message);
	process.exitCode = 1;
});
