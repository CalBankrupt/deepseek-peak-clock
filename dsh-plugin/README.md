# dsh-peak-clock —— 在 DSH 里看 DeepSeek 峰谷时段

侧栏底部一个状态位：`● 谷 44:12`，绿色=谷、红色=峰，数字是距离下一次价格切换的倒计时。
点开是一个小卡片：完整倒计时、切换时刻、两个模型的价格表。设置页里还有一整页。

纯本地计算：不联网、无后台进程、无 MCP 工具。

## 结构

| 文件 | 作用 |
|---|---|
| `client.js` | Client 半（`window.__ModuleLoader__.load`），界面与计时全在这里 |
| `index.js` | Host 半，空的 `apply()`，只为满足 bundle 的 Host 入口要求 |
| `cordis.patch.yml` | 把本 bundle insert 进 profile |
| `package.json` | bundle 声明：`dsh.bundle.patch` + `dsh.client` |

`client.js` 是 **构建产物**，由仓库根的 `build.mjs` 把 `src/clock-core.js` 内联进来生成。
不要直接改它。

## 规则

- 峰：北京时间周一至周五（不含法定节假日）9:00–12:00、14:00–18:00
- 其余时段（周末、法定节假日全天、工作日的午间与夜间）为谷，价格是峰的一半
- 调休补班的周末仍按周末计，全天按谷价

节假日表内置 2025–2026，2027 留空（安排尚未公布）。
缺数据时判断退化为「仅按工作日」，设置页与卡片上会给出黄色提示。
补数据：编辑 `src/clock-core.js` 的 `HOLIDAYS`，跑 `node build.mjs`，重新安装。

## 装配

用仓库根的 `install-plugin.ps1`：

```powershell
# 安装（会备份 package.json）
.\install-plugin.ps1

# 卸载
.\install-plugin.ps1 -Uninstall
```

脚本做三件事：

1. 把本目录复制到 `<profile>/local-bundles/dsh-peak-clock/`
2. 复制到 `<profile>/node_modules/@local/dsh-peak-clock/`
3. 在 `<profile>/package.json` 的 `dependencies` 与 `dsh.profile.bundles` 里登记

**装完必须重启 DSH**，Client 半才会被打包进界面。
