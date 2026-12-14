# 发布与分享（GitHub / npm / 插件市场）

本仓库已经按“可发布插件包”准备好。下面的命令把 `<you>` 换成一个 GitHub 用户名（例如 `alice`），
`<repo>` 默认就是 `dsh-timeback`。

## 0. 仓库当前状态（已准备好的部分）

- 仓库根目录就是插件包：`package.json` 里的 `dsh.bundle.patch` 指向 `cordis.patch.yml`，
  `dsh.client` 声明浏览器半，`engines.dsh` 覆盖当前运行时 `0.3.0-rc.2`；
- 无需构建：`client.js` / `index.js` / `src/*.js` 都是可直接加载的 ESM/浏览器模块；
- `npm test` 的 40 个测试只用 Node 内置 `node:test`，CI 工作流已放在 `.github/workflows/test.yml`；
- `.gitignore` 排除了 `node_modules`、`*.tgz` 和临时文件；
- `LICENSE`（MIT）、`ACKNOWLEDGEMENTS.md`、`README.md`、`docs/` 齐全，可随仓库和 npm 包分发。

**需要你做的**：创建 GitHub 仓库、推送、按需发布 npm / 提交插件市场。下面逐条给命令。

## 1. 填写仓库元数据（一次性）

创建仓库后把真实地址写进 `package.json`：

```bash
export GH_USER=<you>
node -e 'const fs=require("fs");const p=JSON.parse(fs.readFileSync("package.json","utf8"));
p.repository={type:"git",url:`https://github.com/${process.env.GH_USER}/dsh-timeback.git`};
p.homepage=`https://github.com/${process.env.GH_USER}/dsh-timeback#readme`;
p.bugs={url:`https://github.com/${process.env.GH_USER}/dsh-timeback/issues`};
fs.writeFileSync("package.json",JSON.stringify(p,null,2)+"\n")'
```

设置你自己的 git 身份（首次提交作者应为占位身份时，用最后一行改写）：

```bash
git config --global user.name "Your Name"
git config --global user.email "you@example.com"
# 如果已经有初始提交并想改成你的身份：
git commit --amend --reset-author --no-edit
```

## 2. 创建 GitHub 仓库并推送

1. 在 GitHub 网页新建空仓库 `dsh-timeback`：**不要**勾选初始化 README / .gitignore / LICENSE（避免冲突）。
2. 在本地仓库目录执行：

```bash
git remote add origin git@github.com:<you>/dsh-timeback.git   # 或 https://github.com/<you>/dsh-timeback.git
git push -u origin main
# 可选：给这次发布打标签（推荐用 Release 记录版本）
git tag v0.5.9
git push origin v0.5.9
```

推送完成后，仓库首页应能看到 README、源码和“40 tests passing”的 CI 徽章（在 Actions 里）。

## 3. 让其他人安装（不需要 npm）

DSH 的插件安装走 profile，先让用户确认自己用的是哪一套 profile：

| 使用方式 | profile |
|---|---|
| 浏览器 / `dsh web` | `web` |
| 桌面 App | `desktop` |

**从 GitHub 直接安装**（pnpm 支持的 git 规格）：

```bash
# 最新 main
dsh plugin --profile web add github:<you>/dsh-timeback
# 指定标签/版本（推荐给用户精确版本）
dsh plugin --profile web add github:<you>/dsh-timeback#v0.5.9
# 或者完整 URL
dsh plugin --profile web add https://github.com/<you>/dsh-timeback.git
```

**离线 tarball 安装**（适合发压缩包）：

```bash
npm pack                      # 生成 dsh-timeback-0.5.9.tgz
dsh plugin --profile web add ./dsh-timeback-0.5.9.tgz
```

**本地目录安装**（开发者）：

```bash
dsh plugin --profile web add /path/to/timeback
```

安装后的固定动作：

1. 重启 `dsh web`（或桌面 App）；
2. 浏览器硬刷新（Ctrl+Shift+R）；
3. 打开任意会话，检查：输入框上方「⏱ 时间回溯」、会话标题栏时钟按钮、右侧栏指南里的「时间回溯」；
4. 面板右上角构建标记应为当前版本（例如 `0.5.9+pan`）；工作区记录默认**关闭**，需要在新会话行 / 工作区 ⋯ 菜单 / 面板里勾选。

> 注意：仓库根目录必须就是包根（`package.json` 与 `cordis.patch.yml` 在同一目录）。本仓库已满足，
> 不要把它们移进子目录，否则 `github:...` 安装会因为找不到 `dsh.bundle.patch` 而只装成普通依赖、不激活插件。

## 4. 发布到 npm（推荐，插件市场和 `add <包名>` 都依赖它）

```bash
# 名字是否可用（404 = 可用；本插件当前使用 dsh-timeback）
npm view dsh-timeback version

npm login
npm pack --dry-run     # 检查打包清单：约 17 个文件，不应包含 test/、research/、.github/
npm publish            # 公开包名直接发布；如果改成 scoped 包才需要 --access public
```

发布后用户安装：

```bash
dsh plugin --profile web add dsh-timeback
dsh plugin --profile web add dsh-timeback@0.5.9
```

升级发布流程：改代码 → `npm test` → `npm version patch|minor` → `git push --follow-tags` → `npm publish`。
插件市场索引里的 `engines.dsh` 与 `package.json` 保持一致。

## 5. 上架 DSH 插件市场 / 目录

DSH 没有官方中央商店；Discover 读取的是 format-1 JSON 索引，实际入口是社区目录：

1. **GitHub topic**：给仓库加 `dsh-plugin` topic —— dshplugin.online / dshhub 会自动扫描收录；
2. **awesome-dsh-plugin**：向 <https://github.com/awesome-dsh-plugin/awesome-dsh-plugin> 提 PR，
   新增 `data/plugins/<your>__dsh-timeback.yml`：

   ```yaml
   url: https://github.com/<you>/dsh-timeback
   name: <you>/dsh-timeback
   category: session
   description:
     en: 'Conversation map with per-workspace file checkpoints: branch, rewind and restore files together.'
     zh: '带工作区文件快照的对话地图：分支、回溯与文件恢复一体，支持删除节点之后的内容。'
   ```

3. **dshbase**：<https://github.com/ylwl1997/dshbase/issues> 用插件提交表单；
4. **dshhub**：<https://dshhub.dev/submit>（要求声明许可证，本仓库 MIT）；
5. **自建索引**（可选）：按 format-1 写一个 `index.json` 放静态托管，例如：

   ```json
   {
     "format": 1,
     "title": "My DSH plugins",
     "plugins": [
       {
         "name": "dsh-timeback",
         "title": "Timeback",
         "description": "Conversation map with workspace file checkpoints.",
         "metadata": { "category": "session", "keywords": ["checkpoint", "rewind", "branch"] },
         "versions": [
           {
             "version": "0.5.9",
             "publishTimestamp": 1796016000,
             "source": { "type": "npm" },
             "engines": { "dsh": ">=0.2.2-rc.1 <0.4.0-0" }
           }
         ]
       }
     ]
   }
   ```

   然后用户在 `Plugins → Discover → Index sources` 添加该 URL 即可。

## 5.5 Trusted Publishing（GitHub OIDC，推荐用于后续发版）

首次发布（0.6.0）为手动完成；**Trusted Publishing 已配置并验证通过**（0.6.1 起由
GitHub Actions OIDC 发布，带 provenance）。工作流里**没有任何 npm token**，npm 会用
OIDC 换一个短期的发布凭证。

仓库里已带 [`.github/workflows/publish.yml`](../.github/workflows/publish.yml)：
`release: published` 或手动 `workflow_dispatch` 触发，`permissions.id-token: write`，
跑测试后执行 `npm publish --provenance`，没有 `NODE_AUTH_TOKEN`。

在 npm 侧一次性配置：

1. 打开 <https://www.npmjs.com/package/dsh-timeback/access>（或包页面 → Settings →
   **Trusted Publishers**）
2. **Add publisher** → 选 **GitHub Actions**
3. 填：
   - Organization or user: `ppmchen`
   - Repository: `dsh-timeback`
   - Workflow filename: `publish.yml`（只写文件名，不带路径）
   - Environment: `npm`（与 workflow 里的 `environment: npm` 一致；不设环境名也可以，但两边必须一致）
4. 保存时按提示完成 2FA（你的安全密钥）

之后每次发版：

```bash
# 1) 同步版本：package.json version 与 client.js BUILD（如 0.6.2 / '0.6.2+xxx'）
node --test test/*.test.js
git add -A && git commit -m "release: 0.6.2"
git push

# 2) 打 tag 并推送；push tag 会直接触发 publish workflow
git tag v0.6.2 && git push origin v0.6.2

# 3) workflow 自动校验 tag、跑测试并 npm publish --provenance
```

也可以从 GitHub Actions 手动触发 `publish`（workflow_dispatch），或在 npm 侧用
`npm stage publish` 先暂存、再人工 2FA 审批。

可在 npm 包页面看到 **Provenance** 徽章；安装侧可用 `npm audit signatures` 验证签名。

注意：同一个版本号不能重复发布；发布前务必先 bump 版本。首次配置 Trusted Publisher 后，
建议把旧的发布 token（如果有）在 npm → Access Tokens 里撤销。

## 6. 发布前检查清单

- [ ] `node --test test/*.test.js` 全绿（当前 65 个）
- [ ] `package.json` 的 `version` 与 `client.js` 里的 `BUILD` 一致
- [ ] `npm pack --dry-run` 里包含 `index.js`、`client.js`、`src/`、`locale/`、`icon.svg`、`cordis.patch.yml`
- [ ] `LICENSE`、`ACKNOWLEDGEMENTS.md`、`README.md` 是当前行为（记录按工作区开关、删除=截断分支+归档）
- [ ] README 的安装命令、限制（DSH 日志只追加；归档可恢复；大小守卫）是最新的
- [ ] CI 通过；tag 与 npm 版本一致
- [ ] 安装到另一个全新 profile 实测一次（`dsh plugin --profile <name> add <包>` → 重启 → 刷新页面 → 勾选工作区记录 → 跑两轮 → 回到前置节点）

## 7. 常见问题

- **别人装完看不到面板**：先重启宿主再硬刷新页面（浏览器半需要刷新才会加载新 bundle）；再确认装对了 profile；
- **安装后插件没有 Host 行**：检查仓库根是否还有 `package.json` 的 `dsh.bundle.patch` 和 `cordis.patch.yml`；
- **`engines.dsh` 不匹配**：DSH 安装时会拒绝；用 `>=0.2.2-rc.1 <0.4.0-0` 覆盖 DSH 0.2.2 与 0.3.x，升级 DSH 大版本时同步调整；
- **工作区默认不记录**：这是设计（隐私）；用户需在面板/工作区菜单/新会话行勾选；
- **发布后市场要等 24 小时才显示可更新**：这是 pnpm 11/12 的供应链保护 `minimumReleaseAge`，默认 1440 分钟（24h）；dshmarket 会把过新的版本先标记为“等待”。管理员可在 profile 的 `pnpm-workspace.yaml` 放宽，例如 `minimumReleaseAge: 0`，或只豁免本插件：
  ```yaml
  minimumReleaseAgeExclude:
    - dsh-timeback
  ```
  Desktop 版可能通过环境变量 `pnpm_config_minimum_release_age` 强制该窗口，需在 Desktop 设置/环境里调整。
- **“删除后续”不是物理删除**：DSH 会话日志 append-only，本插件用“创建截断分支 + 归档旧会话”实现，旧会话可在 DSH 侧栏归档列表恢复。
