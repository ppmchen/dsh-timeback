# 进入 DSH 插件市场

DSH 没有官方中央商店：Web 的 **Discover** 读取用户添加的 format-1 JSON 索引，社区目录
（awesome-dsh-plugin / dshbase / dshhub / dshplugin.online）也读同一种格式。所以“进入插件市场”
有三种互相补充的方式，按投入从低到高排列：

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

## 2. 社区目录（awesome-dsh-plugin，推荐）

1. Fork <https://github.com/awesome-dsh-plugin/awesome-dsh-plugin>；
2. 把本仓库的 [`market/awesome-dsh-plugin.yml`](../market/awesome-dsh-plugin.yml) 复制为
   `data/plugins/ppmchen__dsh-timeback.yml`；
3. 提 PR 到 main。要求：仓库有 `dsh.bundle`、真实代码、topic `dsh-plugin`、描述准确、仓库创建
   ≥1 天；许可证以仓库 LICENSE 为准（本项目 MIT）。
4. PR 合并后会被索引到
   `https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json`（awesome-dsh-plugin.com、dshmarket.com
   等镜像同步），所有添加了这个索引的用户都能搜索安装。

## 3. dshbase / dshhub / dshplugin.online

- **dshplugin.online**：只靠 GitHub topic `dsh-plugin` 自动收录，无需提交；
- **dshbase**：<https://github.com/ylwl1997/dshbase/issues> 用插件提交表单；
- **dshhub**：<https://dshhub.dev/submit>（明确要求声明许可证，本项目 MIT）。

## 4. npm（可选但推荐）

进入目录的用户通常直接 `dsh plugin --profile web add dsh-timeback`，所以发 npm 体验最好：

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
