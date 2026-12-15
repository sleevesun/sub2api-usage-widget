export function inspectServiceAddress(target) {
  let url;
  try {
    url = new URL(target);
  } catch {
    return { error: "请填写完整的服务地址。" };
  }
  if (url.username || url.password || url.href.includes("?") || url.href.includes("#")) {
    return { error: "地址中不能包含凭据、查询参数或片段。" };
  }
  if (url.protocol === "https:") return {};
  if (url.protocol === "http:") {
    if (["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) return {};
    // URL normalizes IPv4 literals. Never infer trust from a hostname prefix.
    if (/^\d+\.\d+\.\d+\.\d+$/.test(url.hostname)) {
      const [a, b] = url.hostname.split(".").map(Number);
      if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) {
        return { lanHttp: true };
      }
    }
  }
  return { error: "请使用 HTTPS。仅本机和内网 IPv4 地址可用 HTTP。" };
}
