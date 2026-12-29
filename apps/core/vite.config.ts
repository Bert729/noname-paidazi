import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

const port = {
	client: 8081,
	server: 8089,
};

const roster = resolve(import.meta.dirname, "../../scripts/roster");
const rosterInputs = [resolve(import.meta.dirname, "noname/init/local-whitelist.json"), resolve(roster, "ratings.js"), resolve(roster, "tiers.html")];
// 每次独立加载数据，避免开发服务器复用修改前的武将和评级模块。
const publishRoster = () => execFileSync(process.execPath, [resolve(roster, "publish.js")], { stdio: "inherit" });

export default defineConfig({
	appType: "mpa",
	root: ".",
	base: "./",
	resolve: {
		alias: {
			"@": "/noname",
			noname: "/noname.js",
		},
	},
	plugins: [
		vue(),
		{
			name: "noname-roster",
			apply: "serve",
			configureServer(server) {
				publishRoster();
				server.watcher.add(rosterInputs);
			},
			handleHotUpdate({ file }) {
				if (rosterInputs.includes(resolve(file))) publishRoster();
			},
		},
	],
	server: {
		host: "127.0.0.1",
		port: port.client,
		fs: {
			allow: ["../.."],
		},
		proxy: {
			"/checkFile": "http://127.0.0.1:" + port.server,
			"/checkDir": "http://127.0.0.1:" + port.server,
			"/readFile": "http://127.0.0.1:" + port.server,
			"/readFileAsText": "http://127.0.0.1:" + port.server,
			"/writeFile": "http://127.0.0.1:" + port.server,
			"/removeFile": "http://127.0.0.1:" + port.server,
			"/getFileList": "http://127.0.0.1:" + port.server,
			"/createDir": "http://127.0.0.1:" + port.server,
			"/removeDir": "http://127.0.0.1:" + port.server,
		},
	},
});
