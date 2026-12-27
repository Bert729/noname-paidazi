import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

// 房主和客户端只比较公开版本。白名单和界面随同步包更新，绝不打包房主的配置或战报。
const hash = createHash("sha256");
for (const file of ["app.js", "index.html", "style.css", "arena.js", "arena.css", "arena-assets.js", "bridge.js", "pack-client.js", "client.mjs", "../../../../apps/core/noname/init/local-whitelist.json"]) {
	hash.update(readFileSync(new URL(file, import.meta.url), "utf8").replaceAll("\r\n", "\n"));
}
export const version = "pd2-" + hash.digest("hex").slice(0, 12);
