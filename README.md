# DeepSeek 峰谷时钟

按 DeepSeek 官方定价规则判断现在是 **峰** 还是 **谷**，倒计时到下一次价格切换，并列出两档价格。

两种形态，共用同一份规则代码：**独立网页**（双击即用）与 **DSH 侧栏插件**。

仓库里另收了一个 DSH 扩展：**会话清理**（[`extensions/session-cleanup/`](extensions/session-cleanup/)），在设置页用表格管理本机会话，支持筛选、恢复归档与彻底删除。安装脚本会一并装上。

![深色预览](docs/preview-dark.png)

## 功能

- **峰 / 谷判定**：北京时间工作日 9:00–12:00、14:00–18:00 为峰；周末、法定节假日全天、工作日的午间与夜间为谷
- **倒计时**：实时显示距离下一次切换还有多久，跨周末/长假会正确累加到几十小时
- **价格表**：`deepseek-flash` 与 `deepseek-v4-pro` 的谷/峰两档价，当前档位高亮
- **纯本地计算**：不联网、无后台进程、无 API key；节假日表内置在代码里

## 用法

### 在线版

<https://calbankrupt.github.io/deepseek-peak-clock/>

### 本地网页

下载或克隆后直接双击 `peak-clock.html`。深/浅色跟随系统，宽度自适应，适合钉一个小窗口。

### DSH 插件

需要 DeepSeek Harness 桌面端（DSH）。

```powershell
git clone https://github.com/CalBankrupt/deepseek-peak-clock.git
cd deepseek-peak-clock
.\install-plugin.ps1
```

然后**完全退出并重启 DSH**，侧栏底部会出现状态位：

- `● 谷 31:20` —— 绿色，谷时段
- `● 峰 1:20:03` —— 红色，峰时段

悬停看冻结的倒计时与切换时刻（悬停瞬间定格，不会闪），点击打开完整卡片（倒计时 + 价格表）。设置页左侧还会多一项「DeepSeek 峰谷时钟」。

脚本默认把仓库里的**两个插件**都装上：峰谷时钟与会话清理。只想要其中一个时用 `-Plugin`：

```powershell
.\install-plugin.ps1 -Plugin peak-clock
.\install-plugin.ps1 -Plugin session-cleanup
```

每个插件都会复制到 `<profile>\local-bundles\` 与 `<profile>\node_modules\@local\`，再在 `<profile>\package.json` 的 `dependencies`、`dsh.profile.bundles` 里登记。改动前会自动备份 `package.json`。

profile 目录默认取 `%USERPROFILE%\.dsh\profiles\desktop`，也可以用 `-ProfileDir` 指定：

```powershell
.\install-plugin.ps1 -ProfileDir 'D:\some\profile'
```

卸载（默认卸全部，也可以只卸一个）：

```powershell
.\install-plugin.ps1 -Uninstall
.\install-plugin.ps1 -Plugin session-cleanup -Uninstall
```

## 扩展：会话清理

DSH 只有「归档」，没有「删除」——归档只是往 `workspace.json` 的 `archivedSessionIds` 里记一个 id，会话正文仍然留在磁盘。这个扩展在设置页补了一整页「会话清理」：

- **完整列表**：数据取自持久化后端，包含侧栏没展开的历史会话
- **筛选与搜索**：全部 / 已归档 / 未归档，按标题、目录或 id 过滤
- **批量删除**：勾选后二次确认，一次删多个；也可「删除全部已归档」
- **恢复归档**：放回侧栏原位置，不动文件
- **失效记录**：归档集合里正文已丢失的 id 标成「已失效」，可单独清掉标记

删除会同时清掉三处：会话正文目录、投影缓存、工作区引用，顺序是「先清注册表、再删文件」，避免留下悬空的归档标记。附件（`~/.dsh/attachments/`）按内容哈希共享，不随会话删除自动清理。

细节与排错见 [`extensions/session-cleanup/README.md`](extensions/session-cleanup/README.md)。

## 规则

来源：<https://api-docs.deepseek.com/zh-cn/quick_start/pricing>

> 空闲时段价格为高峰时段价格的一半。北京时间周一至周五（不含中国法定节假日）9:00 - 12:00、14:00 - 18:00 为高峰时段；其余时段，包括周末及中国法定节假日全天均为空闲时段。

实现上有三个容易写错的点：

1. 峰只在**工作日** —— 只看钟点会把周末上午误判成峰。
2. 调休补班的周六周日**仍是周末**，全天按谷价。
3. 北京时间恒为 UTC+8（1991 年后无夏令时），可以直接做算术，不受本机时区影响。

## 价格

元 / 百万 tokens（谷 / 峰），抓取于 2026-10-20：

| 模型 | 输入·缓存命中 | 输入·缓存未命中 | 输出 |
|---|---|---|---|
| `deepseek-flash` | 0.02 / 0.04 | 1 / 2 | 4 / 8 |
| `deepseek-v4-pro` | 0.15 / 0.30 | 4.5 / 9.0 | 13.5 / 27.0 |

## 数据更新

节假日表内置 **2025–2026**。2027 年的安排通常在前一年 11 月前后由国务院公布，公布后：

1. 编辑 `src/clock-core.js` 里的 `HOLIDAYS`，补上该年的放假日
2. `node build.mjs`
3. `node src/clock-core.test.cjs` 确认规则没跑偏
4. 重新运行 `install-plugin.ps1` 并重启 DSH

缺数据的年份会退化成「仅按工作日」估算，界面与设置页都会给出黄色提示 —— 此时该年的法定假日会被误判成峰。

## 开发

零依赖，只需要 Node.js 18+。

```powershell
node build.mjs               # 由 src/ 生成 peak-clock.html、docs/index.html、dsh-plugin/client.js
node build.mjs --check       # 只校验产物是否与源码同步
node src/clock-core.test.cjs # 边界用例：周末、长假、高峰首尾秒、跨 63 小时等
node extensions/session-cleanup/test/host.test.mjs  # 会话清理 Host 半的离线回归
```

规则只有一份：`src/clock-core.js`。两个产物都是构建时把它内联进去的，**不要直接改 `peak-clock.html` 或 `dsh-plugin/client.js`**。

会话清理扩展没有构建步骤，`extensions/session-cleanup/` 下的 `index.js` 与 `client.js` 就是源码本身。

插件加载路径另有一个无头浏览器自检（`test/plugin-harness.html`），会断言模块能加载、两个 slot 能注册、组件能渲染，以及侧栏按钮上没有会引发频闪的原生 `title`。

### 目录

```
.
├── peak-clock.html          # 构建产物：独立网页
├── docs/
│   ├── index.html           # 同一份页面，供 GitHub Pages 发布
│   └── preview-*.png        # README 用的截图
├── src/
│   ├── clock-core.js        # 规则 / 节假日 / 价格（唯一来源）
│   ├── clock-core.test.cjs  # 规则自测
│   ├── page.template.html   # 网页模板
│   └── client.template.js   # DSH Client 半模板
├── dsh-plugin/              # 峰谷时钟：构建产物 + bundle 清单
├── extensions/
│   └── session-cleanup/     # 会话清理扩展：Host 半 + Client 半 + 回归测试
├── test/
│   └── plugin-harness.html  # 插件加载与渲染自检
├── build.mjs
└── install-plugin.ps1       # 安装 / 卸载（-Plugin 选单个）
```

## 来源

- 价格与时段规则：[DeepSeek API 文档 · 模型 & 价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing)
- 节假日数据：国务院办公厅节假日安排，经 [holiday-cn](https://github.com/NateScarlet/holiday-cn) 整理
- 灵感：[ds-price-clock](https://waynegeng.github.io/ds-price-clock/)（一个同主题的极简网页）

## License

[MIT](LICENSE)
