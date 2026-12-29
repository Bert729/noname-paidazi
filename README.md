# 无名杀 · 牌搭子联机版

基于 [libnoname/noname v1.11.7](https://github.com/libnoname/noname/tree/v1.11.7) 的个人修改版，沿用 [GPL-3.0](./LICENSE)。军争八人、2v2 和斗地主均支持好友联机、无名杀原生 AI 补位和观战。房主可在「牌桌设置」调整原生 AI 的操作倍速，无需模型密钥。游戏包含自定义将池、Bert（谋关羽、谋赵云）和涛（王濬、张裕、孙策、郭淮、吕据）两个自制武将包。

## 第一次玩（Windows x64）

1. 安装 [Git for Windows](https://git-scm.com/download/win) 和 [Node.js](https://nodejs.org/)（推荐 24 LTS，含 npm），准备好 Edge 或 Chrome。
2. 在想存放游戏的文件夹中打开终端，执行下面这条命令。首次下载包含无名杀本体和资源，建议留出几 GB 磁盘空间。

   ```powershell
   git clone --depth 1 https://github.com/Bert729/noname-paidazi.git
   ```

3. 进入新建的 `noname-paidazi` 文件夹，双击 **[启动牌搭子.cmd](./启动牌搭子.cmd)**。首次启动需联网安装依赖并构建本体，完成后会自动打开浏览器。游玩期间保留命令窗口。
4. 在模式列表点「联机」。房主选「做主机」，创建房间并发出邀请。好友选「加入房间」，粘贴完整邀请链接（含 `#` 后的部分），入座并准备。

## 以后更新

双方结束对局并运行 [工具/停止牌搭子.cmd](./工具/停止牌搭子.cmd)，然后各自双击 **[更新并启动.cmd](./更新并启动.cmd)**。脚本用 `git pull --ff-only` 拉取当前仓库的 main 分支，按需安装依赖和构建，保留 `output/paidazi/` 下的本机设置。平时直接启动即可。习惯用 Git 的玩家也可以手动拉取再启动。

- **以前收到过压缩包**　请在新文件夹克隆一次。旧压缩包和 GitHub 的 Download ZIP 都不含 Git 历史，无法直接拉取。不要将旧包解压到新目录。
- **异地开房**　源码版未附带隧道程序。只有需要公网邀请的房主要准备 [cloudflared](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/)，放在 `output/tools/cloudflared.exe` 或加入 PATH。加入房间和局域网联机不需要它。
- **配置与隐私**　只把房间邀请私发给同桌玩家。不要共享整个 `output/`。开启外部模型前请告知同桌玩家，模型服务会收到 AI 可见的牌局信息与聊天。

详见 [牌搭子联机说明](./packages/extension/paidazi/README.md) 和 [将池与梯度表](./docs/tiers.html)。

调整默认将池时，在 `apps/core/noname/init/local-whitelist.json` 修改名单，在同目录的 `poolUpdate.js` 追加本次增删的编号，并在 `scripts/roster/ratings.js` 按军八表现更新评级和点评。开发服务器和构建流程会同步生成禁将清单与梯度表，也可以单独运行 `node scripts/roster/publish.js`。尚无评级的新版本会标为「待评级」。个人禁将和房主自定义将池不会改写这份默认榜单。

---

<h1 align="center">无名杀（上游项目说明）</h1>

<p align="center">
  <a href="https://github.com/libnoname/noname/actions/workflows/build.yml"><img alt="构建状态" src="https://img.shields.io/github/actions/workflow/status/libnoname/noname/build.yml?branch=main&style=flat-square"></a>
  <a href="https://github.com/libnoname/noname/releases/latest"><img alt="最新版本" src="https://img.shields.io/github/v/release/libnoname/noname?display_name=tag&style=flat-square"></a>
  <a href="https://github.com/libnoname/noname/releases"><img alt="累计下载" src="https://img.shields.io/github/downloads/libnoname/noname/total?style=flat-square"></a>
  <a href="https://github.com/libnoname/noname/graphs/contributors"><img alt="项目贡献者" src="https://img.shields.io/github/contributors/libnoname/noname?style=flat-square"></a>
  <a href="./LICENSE"><img alt="许可证" src="https://img.shields.io/github/license/libnoname/noname?style=flat-square"></a>
</p>

## 项目使用约定

本项目基于 GPL 3.0 协议开源，使用此项目时请遵守开源协议。  
除此外，希望你在使用代码时已经了解以下额外说明：

1. 打包、二次分发 **请保留代码出处**：<https://github.com/libnoname/noname>
2. 请不要用于商业用途。

## 快速启动

### 环境要求

> **提示：** 请参考 [本地文档](./docs/how-to-start.md) 或 [github文档](https://github.com/libnoname/noname/wiki/%E5%A6%82%E4%BD%95%E8%BF%90%E8%A1%8C%E6%97%A0%E5%90%8D%E6%9D%80%EF%BC%88%E7%A8%8B%E5%BA%8F%E5%91%98%E7%89%88%EF%BC%89) 配置环境。

- [Node.js](https://nodejs.org/) ^20.19.0 || >=22.12.0
- [pnpm](https://pnpm.io/) >= 9
- Webview: Chromium >= 91 || Safari >=16.4.0 (暂不支持Firefox)

### 安装依赖

```bash
pnpm install
```

### 启动

```bash
pnpm dev
```

---

贡献代码可阅读相关文档：

[Git 下载安装指南](https://github.com/libnoname/noname/wiki/Git%E4%B8%8B%E8%BD%BD%E5%AE%89%E8%A3%85%E6%8C%87%E5%8D%97)

[Github 桌面版客户端使用入门](https://docs.github.com/zh/desktop/overview/getting-started-with-github-desktop)

[如何提交代码到《无名杀》Github 仓库](https://github.com/libnoname/noname/wiki/%E5%A6%82%E4%BD%95%E6%8F%90%E4%BA%A4%E4%BB%A3%E7%A0%81%E5%88%B0%E3%80%8A%E6%97%A0%E5%90%8D%E6%9D%80%E3%80%8BGithub%E4%BB%93%E5%BA%93)

[《无名杀》项目 Pull Request 提交规范](https://github.com/libnoname/noname/wiki/%E3%80%8A%E6%97%A0%E5%90%8D%E6%9D%80%E3%80%8B%E9%A1%B9%E7%9B%AE-Pull-Request-%E6%8F%90%E4%BA%A4%E8%A7%84%E8%8C%83)

客户端下载戳这里：

安卓： <https://github.com/nonameShijian/noname-shijian-android/releases/tag/v1.6.8>

PC:  <https://github.com/nonameShijian/noname/releases/tag/v1.75>

网页端推荐使用 Chrome 系内核浏览器游玩，暂不支持 Firefox 浏览器

请尽量保证游玩的 Chrome 系浏览器或手机 Webview 的`内核版本大于等于91`

---

最近有一伙人号称是《无名杀十周年》的开发团队，宣称《无名杀十周年》“全新无名杀，比旧版拥有更多武将，兼容更多扩展”，实际上:

- 《无名杀十周年》（原《无名杀清瑶版》）由无名杀 v1.9.124 修改而来，属于无名杀的一种**Fork**，并非“全新无名杀”；且《无名杀十周年》开发团队**公然违反 GPL-3.0 协议**，详情请看[这里](https://github.com/github/dmca/blob/master/2023/09/2023-09-20-noname.md)、[这里](https://tieba.baidu.com/p/8623890806)以及[这里](https://tieba.baidu.com/p/8624582238)。
- 《无名杀十周年》至今没有更新神典韦等新机制武将，且删除了部分无名杀的原创武将，导致《无名杀十周年》的武将数量远远不及无名杀前几个版本的武将数量；不仅如此，《无名杀十周年》自分裂后的部分武将源码依然来自无名杀和其他开发者开源的代码。
- 《无名杀十周年》兼容扩展的方式是不更新本体数据，从而导致《无名杀十周年》仍然在用 1.9.124 版本的代码，无法兼容使用 1.10 以后功能的扩展；而且《无名杀十周年》开发团队在使用**大量**GPL-3.0 开源的代码后对生成产物进行了**混淆加密**，在**违反开源精神**的同时，也导致扩展稳定性极具下降，更容易出问题。

《无名杀十周年》就是彻头彻尾的骗局，《无名杀十周年》的开发团队更是一群拿无名杀吸血的骗子，虽然号称“不忘初心”，却公然对最有资格论述无名杀创作初心的无名杀创始人进行侮辱谩骂，直接违背其制定的规则和开源精神，恶劣程度远超当初在多个无名杀社群“自立”的水叶之流。

先秦介子推曾言：“窃人之财，犹谓之盗，况贪天之功以为己力乎。”无名杀社区发展至今，正是因为有大量的开源代码进行参考，才能不断推陈出新。试想每个扩展开发者在成为一个扩展开发者之前，谁敢说没有大量参考社区内的源码？每个作品凝聚的都是大家的心血，而不是仅仅归属于个别人。我们相信：开放、共享、多元才是无名杀的初心，绝不是封闭、私藏与趋同。

我们在此呼吁无名杀社区正确认识《无名杀十周年》开发团队的一些行为与做法，并希望《无名杀十周年》开发团队能反省迄今以来的所作所为。**自由开源**是无名杀社区的灵魂，希望各方都能够遵循这一精神。
