import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

// 校验联机代码，不比较房主的将池、比赛参考名单或其他个人设置。
const hash = createHash("sha256");
for (const file of ["app.js", "index.html", "style.css", "arena.js", "arena.css", "arena-assets.js", "bridge.js", "pack-client.js", "client.mjs", "roster.js"]) {
	hash.update(readFileSync(new URL(file, import.meta.url), "utf8").replaceAll("\r\n", "\n"));
}
export const version = "pd3-" + hash.digest("hex").slice(0, 12);
