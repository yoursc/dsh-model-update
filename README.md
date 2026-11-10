# DSH 上游模型变更同步助手

## 当前阶段：方案 A（设置基础设施）

界面只有一个入口：**设置 → 模型更新**，内部用两个标签分工。

| 标签 | 职责 |
|---|---|
| 概览（默认） | 当前订阅状态、订阅层级、同步按钮（只读） |
| 更新设置 | 完整配置：订阅聚合、分组增删、移动、隐藏 |
| AI | AI 模型来源（默认 DeepSeek 官方 Flash）、组织习惯、新增/下架默认策略 |

## 界面结构

### 同步标签

- 显示已有模型组（按订阅聚合，只读）；
- 「立即同步」按钮当前禁用，提示上游检查与写回能力待开发。

### AI 标签

- **AI 模型来源**：供应商 + 模型两级选择；默认 `deepseek-official` / `deepseek-flash`；
- 可选来源包括 DeepSeek 官方、DeepSeek 账号（已登录时）以及当前配置的所有 pi-ai Provider；
- 模型组织习惯与新增/下架默认策略保存在这里。

### 更新设置标签

- **更新**：对当前订阅调用 DSH 官方模型发现服务（`llm/discoverModels`），Host 侧完成请求与凭据解析；
- 每个「订阅 + Key」只请求一次，结果按该作用域缓存，供其下所有协议共用；
- 取回的模型中，尚未出现在任何分组里的会进入「待分配」；
- 快照按 `host + apiKeyEnv` 保存，带获取时间。


- 顶部：订阅切换（同一 `协议 + API Key 字段名 + 订阅链接` 的 Provider 合并为一个订阅）；
- 左栏：当前订阅的已规划分组（可折叠、可新增、可删除、模型可移动）；
- 右栏：待分配与隐藏模型；
- 底部折叠区：同步偏好（组织习惯、新增/下架默认策略）。

## 数据边界

- 聚合键：`api` + `apiKeyEnv` + `baseURL`；
- 模型身份：`(providerId, protocol, modelId)`；
- 当前 DSH 已配置模型默认进入左侧对应 Provider 分组；
- 已下架只是状态标记（`available` / `removed` / `unknown`），不新开分组；
- 同一聚合内的多个 Provider route 共享待分配与隐藏区域；
- 保存分组时只替换当前订阅范围，其他订阅数据保持不变。

## 尚未实现

- 上游模型列表获取与差异比对；
- AI 生成修改计划；
- 用户确认后写回 `llm-pi-ai.providers.*.models`；
- 会话内工具交互；
- 定时同步。

因此「立即同步」目前是禁用状态；所有编辑只写入助手自己的规划数据。

## 文件

```
lib/index.js                 Host 入口（官方 Settings Service）
lib/client.js                Web 客户端入口（同步 / 设置两个标签都在这里）
src/model-update-config.js   设置 schema
src/model-update-data.js     聚合、去重、状态等纯函数
test/model-update-data.test.js
test/client-registration.test.js
cordis.patch.yml             bundle 挂载
```

## 安装

```bash
dsh plugin --profile web add link:/workspace/dsh-model-update
```

## 验证

```bash
npm test
node --check lib/client.js
```
