# AGENTS.md — dsh-model-update

给在这个仓库里工作的 AI coding agent。

## 项目
DSH 插件：为用户提供模型更新及管理功能。

## 文件地图

| 路径 | 作用 |
|---|---|
| `README.md` | 面向使用者的说明：安装、界面、当前能力边界 |
| `AGENTS.md` | 本文件：开发纪律、文件地图、约束与红线 |
| `docs/` | 开发文档，见下节「文档」 |
| `cordis.patch.yml` | bundle 挂载：把插件插入 DSH profile |
| `lib/index.js` | Host 入口：注册设置命名空间 |
| `lib/client.js` | Web 客户端入口：设置页界面的全部实现 |
| `src/model-update-config.js` | 插件设置 schema（Schemastery） |
| `src/model-update-data.js` | 纯函数：聚合、归一化、订阅树、列举 URL |
| `test/model-update-data.test.js` | 纯函数单元测试 |
| `test/client-registration.test.js` | 客户端注册契约测试 |
| `test/render-smoke.mjs` | 无 DOM 的元素树渲染冒烟测试 |
| `package.json` | 依赖声明与脚本入口 |

## 文档

| 文档 | 写什么 |
|---|---|
| `docs/产品.md` | 为什么做、给谁、提供什么、明确不做的事、怎样算成功 |
| `docs/待办.md` | 还想做的事，可标暂缓；只列事项与验收 |
| `docs/状态.md` | 现在有什么、怎么验证、已知问题、阻塞项 |

- 范围看 `产品.md`，接下来做什么看 `待办.md`，现在做得怎样看 `状态.md`。
- 同一信息只在一处维护，其他地方引用；发现冲突先改事实源。
- 每份 `docs/*.md` 头部带 `状态: 有效 | 草稿 | 已废弃`。
- 只写当前有效信息，过期内容直接删；不写「待补」「TBD」占位。
- 不维护独立的设计文档和 CHANGELOG；实现取舍在提交信息里说清，代码历史以 Git 为准。

读取顺序：`状态.md` → `待办.md` → `产品.md`。

## 开发与验收

- 改完一处跑受影响的测试（对应单测或渲染用例），一句话说结论。
- 功能收尾跑 `npm test` 与 `npm run render`（不涉及界面可不跑 render），结果写进 `状态.md` 的「最近阶段验收」。
- 文档写的与代码实际行为不一致时，以实际行为为事实依据，不自行判断谁错，记入 `状态.md` 的已知问题，确认后再改。

## 约束

- 本文件只放长期稳定的约定，不放版本号、进度、中间过程或开发日志。
- 修改本文件必须单独告知用户并获得同意。
- 不维护流水账式 CHANGELOG。

## 红线

- **未经用户确认，不得写入 `llm-pi-ai` 或用户的模型配置**；「全部更新」保持禁用，直到写回功能交付。
- 不要 kill 或自行重启 dsh 进程。
- 不要读、打印、复制或检索任何凭据文件（`~/.dsh/.credentials.yaml`、`.env*` 等）；
  需要确认密钥是否已配置时，只看 `apiKeyEnv` 引用名。
- 不要因为一次拉取失败或某模型暂时消失就删除配置：下架只是状态标记，默认 `removedModelPolicy: 'keep'`。

## 需要用户确认的交互操作

### Git 操作

全局 Git 纪律：commit、push、tag、reset、stash 等写操作必须先获得用户明确确认。

目标模式会自动推进任务，因此在目标模式下遇到 Git 写操作时，**必须使用提问选项等待用户确认**，
不能只在普通回复中请求确认，也不能因为目标模式自动推进而跳过确认。

用户未确认时，保持任务等待，不执行 Git 写操作。

## 提交信息

- commit message 用中文 + 约定式前缀（`feat:` / `fix:` / `test:` / `docs:` / `chore(release):`），
  风格参考 `git log`。
- git 操作规范不在这里重复，见全局 AGENTS.md。

## 环境

- 本仓库就在 dsh 会话工作区内；写 `~/.dsh` 或 `/workspace` 其他目录会触发沙箱授权，需要放行。
