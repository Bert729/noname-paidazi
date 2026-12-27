import { execSync } from "node:child_process";
import fs from "node:fs/promises";

execSync("pnpm -F noname... build", { stdio: "inherit" });
// 牌搭子直接运行源码，只有声明了 build 的扩展需要额外打包。
execSync('pnpm -F "./packages/extension/**" run --if-present build', { stdio: "inherit" });

console.log("合并打包结果");
await fs.rm("dist", { recursive: true, force: true });
await fs.mkdir("dist", { recursive: true });
await Promise.all([
	fs.cp("apps/core/dist", "dist", { recursive: true }),
	fs.cp("apps/core/audio", "dist/audio", { recursive: true }),
	fs.cp("apps/core/image", "dist/image", { recursive: true }),
	fs.cp("apps/core/extension", "dist/extension", { recursive: true }),
	fs.cp("docs", "dist/docs", { recursive: true }),
	fs.cp(".nomedia", "dist/.nomedia"),
	fs.cp("LICENSE", "dist/LICENSE"),
	fs.cp("README.md", "dist/README.md")
]);
