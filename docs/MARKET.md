# 进入 DSH 插件市场

DSH 里有两个“市场”入口，收录机制不同：

- **DSH Discover**（宿主自带）：读取用户添加的 **format-1 JSON 索引**；本仓库已生成
  `market/index.json`（见下文第 1 节），加索引源即可搜到，无需审核。
- **dshmarket 应用 / dshmarket.com**：只用**精选目录** awesome-dsh-plugin 的
  `plugins.json`（市场每次打开实时拉取），所以上架 dshmarket = 向 awesome-dsh-plugin 提 PR
  （见下文第 2 节）。dshmarket 可以安装 GitHub 源码条目（`github:` / git 源），**不强制要 npm 包**。

另外，dshmarket 支持用户自己添加 catalog（形状是 `{plugins:[...]}` 的 JSON，不是 format-1 索引），
本仓库的 `market/plugins.json` 就是给这种用法准备的（见下文第 1.5 节）。

所以"进入插件市场"有三条互相补充的路，按投入从低到高排列：

## 0. 前提：仓库公开 + topic

1. GitHub 仓库公开（`https://github.com/ppmchen/dsh-timeback`）；
2. 仓库 Settings → Topics 添加 **`dsh-plugin`**（dshplugin.online、dshhub 会扫描该 topic）；
3. 仓库首页 About 简介、README 安装命令齐全。

## 1. 自托管索引（最快，100% 可控，无需任何审核）

本仓库已带生成脚本：发布代码 push 后执行

```bash
cd /home/kali/timeback
npm run market:index          # 读取当前 git commit，写 market/index.json
git add market/index.json
git commit -m "chore: regenerate plugin market index"
git push
```

然后把索引地址交给用户（任选一种，都无需托管服务器）：

- `https://raw.githubusercontent.com/ppmchen/dsh-timeback/main/market/index.json`
- `https://cdn.jsdelivr.net/gh/ppmchen/dsh-timeback@main/market/index.json`
- 开启 GitHub Pages（Settings → Pages → Deploy from branch `main` / root）后：
  `https://ppmchen.github.io/dsh-timeback/market/index.json`

用户在 DSH：**Plugins → Discover → Index sources → 添加该 URL**，即可在 Discover 里看到
Timeback 并一键安装；他们的机器上不会出现域名限制（https + 无重定向即可）。

> 每次发版：先 push 代码/tag，再跑 `npm run market:index` 并 push，索引里的 git commit 永远指向
> 已验证的代码。若已发 npm，可执行 `npm run market:index -- --npm`，索引改用 npm 源。

## 1.5 立即在你自己的 dshmarket 里搜到（无需等 PR）

dshmarket 的 **设置 → 插件市场 → 目录/catalogs** 支持添加自定义 catalog（URL 指向
`{ "plugins": [ ... ] }` 形状的 JSON）。本仓库提供了
[`market/plugins.json`](../market/plugins.json)，安装源是 git（固定 tag `v0.5.9`，无需 npm）：

```
https://raw.githubusercontent.com/ppmchen/dsh-timeback/main/market/plugins.json
```

把它加进 dshmarket 的 catalog 列表后，市场里就能搜到并安装 Timeback。这条只影响你自己的
dshmarket；要让所有人的 dshmarket 搜到，必须走下一节的公共目录 PR。

## 2. 社区目录（awesome-dsh-plugin，dshmarket 的唯一公共收录方式，推荐）

1. Fork <https://github.com/awesome-dsh-plugin/awesome-dsh-plugin>；
2. 把本仓库的 [`market/awesome-dsh-plugin.yml`](../market/awesome-dsh-plugin.yml) 复制为
   `data/plugins/ppmchen__dsh-timeback.yml`；
3. 提 PR 到 main。要求：仓库有 `dsh.bundle`、真实代码、topic `dsh-plugin`、描述准确、仓库创建
   **≥1 天**（`check-submission.mjs` 的 `MIN_AGE_DAYS = 1`，刚建的仓库 PR 会红叉，等满 24 小时后
   自动/重跑通过）；许可证以仓库 LICENSE 为准（本项目 MIT）。公共目录 merges 后，目录 CI 每日重建
   `plugins.json`，dshmarket 下次打开即可搜到（通常合并后 ≤1 天）。
4. PR 合并后会被索引到
   `https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json`（awesome-dsh-plugin.com、dshmarket.com
   等镜像同步），所有添加了这个索引的用户都能搜索安装。

## 3. dshbase / dshhub / dshplugin.online

- **dshplugin.online**：只靠 GitHub topic `dsh-plugin` 自动收录，无需提交；
- **dshbase**：<https://github.com/ylwl1997/dshbase/issues> 用插件提交表单；
- **dshhub**：<https://dshhub.dev/submit>（明确要求声明许可证，本项目 MIT）。

## 4. npm（已发布 0.6.0）

`dsh-timeback@0.7.12` 已发布到官方 npm（<https://www.npmjs.com/package/dsh-timeback>），
用户可以直接安装/固定版本：

```bash
dsh plugin --profile web add dsh-timeback
dsh plugin --profile web add dsh-timeback@0.7.12
```

awesome 目录 CI 会从 npm 自动补充映射，之后市场安装和更新会走 registry。发布流程参考：

```bash
cd /home/kali/timeback
npm login --registry=https://registry.npmjs.org/    # 当前本机默认 registry 是 npmmirror，必须显式切官方
npm test
npm pack --dry-run
npm publish
```

`package.json` 已声明 `publishConfig.registry = https://registry.npmjs.org/`，只要 token 属于官方
npm 即可；包名 `dsh-timeback` 当前未被占用（发布前再 `npm view dsh-timeback version` 确认 404）。

## 5. 每次发版的顺序

1. 改代码 → `node --test test/*.test.js`；
2. 同步版本：`package.json` 的 `version` 与 `client.js` 的 `BUILD` 标记；
3. `git add -A && git commit && git tag vX.Y.Z && git push --follow-tags`；
4. （可选）`npm publish`；
5. `npm run market:index`（或加 `--npm`）→ commit → push；
6. 在 DSH Discover 里验证：索引能加载、版本号正确、安装目标可解析。

## 6. format-1 校验要点（避免索引被拒）

- 根对象：`format: 1`、`title`（必须含 `en` 的 LocalizedText）、`plugins[]`；
- 每个 version：`version`（SemVer）、`publishTimestamp`（Unix 秒）、`source`
  （`{type:'git',url,commit:40hex}` 或 `{type:'npm'}`）、可选 `engines.dsh`；
- 托管：UTF-8 JSON、HTTP 2xx、**不跟随重定向**、远程网络用 https；
- 索引里没有 license 字段，但各目录要求仓库声明许可证（本项目 MIT）。
