# 会话清理（DSH 扩展）

在 DSH 设置页新增一整页「会话清理」：表格列出本机会话，可按归档状态筛选，勾选后彻底删除（正文日志 + 投影缓存 + 工作区引用），也可以把归档会话恢复出来。

DSH 本身没有删除会话的入口：归档只往 `workspace.json` 的 `archivedSessionIds` 里记一个 id，持久化层也明确写了「不删除会话文件，seam 无删除接口」。这个扩展补上缺的那一半。

## 能做什么

- **完整列表**：数据来自持久化后端 `sessionPersistence`，包含未在侧栏展开的历史会话，而不只是当前打开的会话
- **筛选与搜索**：全部 / 已归档 / 未归档，按标题、目录或会话 id 过滤
- **批量删除**：勾选后二次确认，一次删多个
- **一键清理归档**：「删除全部已归档」
- **恢复归档**：把会话放回侧栏原位置，不动任何文件
- **失效记录**：归档集合里正文已不在磁盘的 id 会标成「已失效」，可以单独清掉标记

## 安装

在仓库根目录：

```powershell
.\install-plugin.ps1                      # 装全部插件（峰谷时钟 + 会话清理）
.\install-plugin.ps1 -Plugin session-cleanup   # 只装这一个
```

装完**完全退出并重启 DSH**，设置页左侧会出现「会话清理」。

## 结构

| 文件 | 作用 |
|---|---|
| `index.js` | Host 半：枚举会话、删除文件、清理注册表，在 `127.0.0.1:37990` 暴露接口 |
| `client.js` | Client 半：注册 `settings.section` slot，渲染表格页面 |
| `cordis.patch.yml` | bundle 声明 |
| `test/host.test.mjs` | 离线回归：合成数据起服务，验证列表 / 失效记录 / 恢复 / 来源拦截 |

## 接口

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/list` | 会话列表 + 统计（总数、归档数、失效记录数、占用字节） |
| POST | `/delete` | `{ ids: string[] }` 删除正文目录、投影缓存与工作区引用 |
| POST | `/restore` | `{ ids: string[] }` 取消归档 |
| GET | `/health` | 端口与 DSH_HOME 自检 |
| GET | `/debug` | 注册表原始状态，排查「归档标记与磁盘不一致」 |

只绑定回环地址，并做 Origin 白名单（`dsh-app://*`、`127.0.0.1`、`localhost`、空 Origin），外部网页无法调用。

端口可用 `DSH_SESSION_CLEANUP_PORT` 覆盖；改端口时 `client.js` 顶部的 `ENDPOINT` 要一起改。

## 删除做了什么

1. 清理注册表：`archivedSessionIds`、`pinnedSessionIds`、各工作区的 `sessionIds`
2. 删除会话目录（`~/.dsh/sessions/<项目>/<会话id>/`）
3. 删除投影缓存（`~/.dsh/storages/session_projcache/sessions/<id>.json`）

顺序刻意是「**先清注册表、再删文件**」：文件删不掉时不会留下悬空的归档标记，最多是「取消归档了但文件还在」，可以重试。

**附件不会自动删除。** `~/.dsh/attachments/v1/objects/` 是按内容哈希共享的，多个会话可能引用同一个对象；删完会话后的孤儿附件需要按引用计数另做清理。

## 已知边界

- 当前正在使用的会话在表格里禁选，避免删掉自己脚下的地板
- 正被 DSH 打开着的会话可能删不掉（Windows 上文件被占用会报 EBUSY/EPERM），切到别的会话再试
- 子智能体会话的 id 是裸 UUID（没有 `session-` 前缀），在侧栏里通常归入「未分组」，这是正常格式

## 排错

- 设置页没有「会话清理」：看 `%APPDATA%\@deepseek-ai\dsh-desktop\logs` 里的加载警告，确认 `node_modules\@local\dsh-session-cleanup` 存在
- 页面显示「无法连接会话清理服务」：端口 37990 被占用，换端口并同步改 `client.js` 的 `ENDPOINT`
- 删除后侧栏仍有条目：重启 DSH 刷新一次；若仍在，用 `/debug` 看注册表里是否还有该 id

## 卸载

```powershell
.\install-plugin.ps1 -Plugin session-cleanup -Uninstall
```
