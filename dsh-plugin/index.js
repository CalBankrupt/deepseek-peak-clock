/**
 * dsh-peak-clock 的 Host 半 —— 什么都不做。
 *
 * 时间规则、倒计时与价格全部在浏览器里算（client.js），
 * 没有网络请求、没有后台进程、没有 MCP 工具。
 *
 * 之所以仍需要一个 Host 入口：bundle 要提供 Client 半时，manifest 需要声明一个
 * Host 入口（与 @local/dsh-novel-update 同构）。文件保持零 import ——
 * profile 目录下没有 node_modules，任何第三方 import 都会 ERR_MODULE_NOT_FOUND。
 */
export function apply() {}
