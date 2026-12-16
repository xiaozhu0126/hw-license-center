# hw-license-center (互为卡密中心)

![License](https://img.shields.io/badge/License-MIT-blue) ![Platform](https://img.shields.io/badge/Platform-Cloudflare%20Workers%20%7C%20Node.js-orange) ![Framework](https://img.shields.io/badge/Framework-Hono-purple) ![Language](https://img.shields.io/badge/Language-TypeScript-3178c6)

> **License key & activation code management center** — software licensing, device binding, JWT auth & AI gateway on Cloudflare Workers (D1) or Node.js.

这是由 **hwdemtv** 团队精心打造的一套基于 **Cloudflare Workers (D1)** 与 **Node.js (Better-SQLite3)** 双栖架构的轻量级、高安全且易于部署的软件激活码（卡密）认证中控系统。

---

## 🌟 核心特性 (v22+)

### 🚀 极致性能
- **双栖架构部署**：原生支持边缘计算 (Serverless) 与私有 VPS (Node.js) 零代码变动迁移。
- **存储吞吐优化**：
  - **CF 边缘端**：基于 Cloudflare D1 分布式数据库，全球低延迟响应。
  - **私有 VPS 端**：深度调优 SQLite WAL 模式，注入 `Normal` 级同步与 64MB 页缓存，读写吞吐提升 300%。
- **服务端游标分页**：针对超大规模卡密资产，实现游标级服务端分页，告警数据秒级加载，杜绝内存阻塞。

### 🔐 严丝合缝的安全防御
- **安全加固 (Defense in Depth)**：
  - **XSS 彻底脱雷**：所有外部输入（如设备名）均经过 API 层脱敏（掩码显示）与前端层 `escapeHTML` 净化，彻底封死 XSS 注入路径。
  - **自适应限流器**：内置频率防御墙。Node 环境下支持基于 `setInterval` 的主动垃圾回收 (GC)，确保存储 Map 绝不产生内存泄漏。
  - **CORS 生产级拦截**：自适应环境识别。生产环境下未授权跨域请求自动全量阻断，从协议层防御 CSRF 风险。
- **JWT 原子校验**：基于 HS256 签名的设备 Token 验证。支持 **Offline Privilege (单码离线特权)**，支持一键下发长达数年的离线免联授权 Ticket。

### 📡 互联与动态控制
- **大模型 BFF 网关 (AI Proxy)**：内置兼容 OpenAI SDK 的代理网关，凭卡密 JWT 即可无感调用 AI（如智谱 GLM-4-Flash），有效隐藏真实 API Key 并支持细粒度的单卡每日调用配额管束。
- **Webhook 发卡全动态化**：后台支持可视化配置 Webhook 密钥，实时热更新生效，完美适配第三方个人发卡网或聚合支付网关。
- **配置热拔插中心**：彻底告别 `.env` 重启魔咒。从解绑额度、AI 设置、门户页面标题，均可在「系统设置」面板秒级在线调整。
- **全域精准广播 (v23+)**：内置广播通知系统。支持全局广播或基于产品 ID 的精准定向推送，`/verify` 接口毫秒级下发，完美适配版本更新与定向营销。
- **设备指纹识别 (Alpha)**：内置设备指纹存储字段，支持拦截 24h 内高频设备迁移行为并自动触发风控降权。

### 🛠️ 管理与 UX
- **沉浸式 Batch Bar**：独创底部悬浮批量控制栏，支持对数万资产进行一键锁定、强杀、扩容与吊销。
- **智能数据流转**：支持带有正则解构能力的 CSV 智能导入，完美闭环 Excel 报表资产迁移。
- **C端自助解绑门户**：提供极简风格的 `/portal` 门户，用户凭卡密即可自助断开旧机授权，释放配额。
- **可视化看板 (v27+)**：管理后台内置纯 CSS 环形图与进度条，实时展示状态分布、设备占用、产品分布与订阅统计。

---

## 🛠️ 技术栈
- **核心框架**: [Hono](https://hono.dev/)
- **逻辑层**: TypeScript
- **数据库隔离层**: 自研 **DBAdapter** (D1 / Better-SQLite3)
- **UI 引擎**: Vanilla JS + CSS Grid (零依赖、零构建)
- **部署工具**: Wrangler / PM2 / Docker

---

## 📚 文档中心 (Documentation)

为了方便开发者快速接入并了解系统底层设计，请参阅以下专项文档：

| 分类 | 标题 | 说明 |
|---|---|---|
| **接入** | [🚀 开发者接入指南](./docs/INTEGRATION.md) | 包含 API 规范、JWT 校验与代码示例 |
| **发卡** | [🔗 Webhook 对接指南](./docs/WEBHOOK_GUIDE.md) | 适配各发卡平台与支付平台的回调 |
| **设备** | [🛡️ 设备指纹开发指南](./docs/device-fingerprint-guide.md) | 不同平台下如何抓取唯一硬件 ID |
| **运维** | [🎯 双栖部署详尽指南](./docs/DUAL_DEPLOYMENT.md) | 深度适配 VPS 与 Cloudflare D1 的调优 |
| **安全** | [🔐 安全策略与审计报告](./docs/SECURITY.md) | 包含 XSS、CORS 与限流器的加固详情 |
| **回顾** | [📅 研发里程碑回顾](./docs/DEVELOPMENT_RETROSPECTIVE.md) | Phase 1-27 详尽研发历程总结 |
| **展望** | [🛤️ 路线图与潜在风险](./docs/ROADMAP_AND_RISKS.md) | 技术债分析与中长期优化方向 |
| **SDK**  | 📦 hw-auth-client (规划中) | 官方 TypeScript SDK，规划支持多域名容灾与静默授权 |

---

## 🚀 快速开始

### 情况 A：部署到 Cloudflare Workers (推荐)
1. 安装依赖：`npm install`
2. 初始化 D1：`npx wrangler d1 create hw-db`
3. 执行架构同步：`npx wrangler d1 execute hw-db --remote --file=./schema.sql`
4. 部署服务：`npx wrangler deploy`

### 情况 B：部署到私有服务器 (Node.js VPS)
1. 环境变量：配置 `.env` 包含 `ADMIN_SECRET` 与 `JWT_SECRET`。
2. 数据库：执行 `mkdir -p .wrangler/... && sqlite3 db.sqlite < schema.sql`。
3. 生产打包：`npm run build:node`。
4. 守护启动：`pm2 start dist/server.js --name "km-center"`。

> 📘 详细文档参考：[双栖部署指南 (docs/DUAL_DEPLOYMENT.md)](./docs/DUAL_DEPLOYMENT.md)

---

## 📄 API 生态概览

| 作用域 | 端点 | 说明 |
|---|---|---|
| **鉴权** | `POST /api/v1/auth/verify` | 设备首次验证与 Token 签发 |
| **门户** | `GET /api/v1/auth/portal/devices` | C端获取脱敏设备清单 |
| **解绑** | `POST /api/v1/auth/unbind` | 自助或管理员强制解绑 |
| **发卡** | `POST /api/v1/auth/webhook/pay` | 适配自动发卡网的入库 Webhook |
| **网关** | `POST /api/v1/ai/chat/completions` | AI 请求代理转发 (需带 Token) |
| **网关** | `GET /api/v1/ai/quota` | 查询卡密今日剩余 AI 调用额度 |
| **管理** | `GET /api/v1/auth/admin/licenses` | 管理后台分页获取全量资产 |

---

## 🛤️ 路线图 (Roadmap)
- [x] **Phase 1-20**: 核心功能原型、JWT 系统、动态配置、Webhook。
- [x] **Phase 21-25**: 基础设施升级 (WAL/Vitest/Error Reporter)、UI 重构、批量操作。
- [x] **Phase 26**: 代码全面审计与安全修复 (XSS & RateLimiter GC)。
- [x] **Phase 27**: 看板可视化图表 (状态分布环形图、设备占用、产品分布、订阅状态统计)。
- [ ] **Phase 28 (近期)**: 自动化容灾备份至 S3/R2，补全 API 审计日志。
- [ ] **Phase 29 (展望)**: 多租户 SaaS 架构支持，更多图表类型 (趋势图、热力图)。

---

## ⚖️ 开源协议
MIT License - **hwdemtv** 荣誉出品。



---

## 本项目在此分支上的改动（Loomy fork）

**上游**：[hwdemtv/hw-license-center](https://github.com/hwdemtv/hw-license-center) · **许可证**：MIT（见 LICENSE，保留原作者版权声明）

改动清单：

| 文件 | 改动 |
|---|---|
| `Dockerfile` | 新增根目录 Dockerfile（Node 20 双阶段构建，产物 `dist/server.cjs`） |
| `package.json` | `build:node` 改输出 `.cjs`；`better-sqlite3` 标记 external |
| `src/server.node.ts` | 首启自动建表 + 增量迁移（原生 Node 模式原本不初始化数据库） |
| `src/routes/ext.ts` | **新增**：心跳与单机 200 窗口上限、IP 网段变动风控、审计哈希链、CSV 导出、解锁/换绑 |
| `src/app.ts` | 挂载上述扩展路由 |

部署：Railway（镜像 `ghcr.io/xiaozhu0126/hw-license-center:latest`），数据落 `/data/db.sqlite`。

> `ADMIN_SECRET` / `JWT_SECRET` 只通过环境变量注入，不保存在仓库。
