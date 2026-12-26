import type { ImportDiagnostic } from "../shared/arxiv";

export function diagnosticMessage(diagnostic: ImportDiagnostic, action: "导入" | "更新" = "导入") {
  const key = diagnostic.messageKey.split(":", 1)[0];
  if (key.startsWith("arxiv.reference.")) return "arXiv URL 或 ID 无效。请使用完整 ID 或官方 abs、html、pdf 链接。";
  if (key.endsWith(".notFound")) {
    if (key.startsWith("arxiv.html")) return "未找到该版本的 arXiv HTML（404）。";
    if (key.startsWith("arxiv.pdf")) return "未找到该版本的 arXiv PDF（404）。";
    return "未找到该 arXiv ID 或指定版本（404）。";
  }
  if (key.endsWith(".forbidden")) return "arXiv 拒绝访问（403）。";
  if (key.endsWith(".rateLimited")) return "arXiv 请求受到限流（429）。请稍后重试。";
  if (key.endsWith(".stalled")) return "arXiv 下载长时间没有进度。请检查网络后重试。";
  if (key.endsWith(".tls")) return "arXiv 连接的 TLS 证书校验失败。";
  if (key.endsWith(".network")) return "无法连接或读取 arXiv 来源。请检查网络后重试。";
  if (key.endsWith(".http")) return "arXiv 返回了非预期 HTTP 响应。请稍后重试。";
  if (key === "arxiv.fetch.cancelled") return `已取消 arXiv ${action}。`;
  if (key === "arxiv.fetch.budget") return "arXiv 响应超过大小限制。";
  if (key === "arxiv.version.withdrawn") return "目标 arXiv 版本已撤稿，未自动改用其他版本。";
  if (key.startsWith("arxiv.version.")) return "无法确定目标 arXiv 版本，未改用其他版本。";
  if (key === "arxiv.html.notHtml" || key === "arxiv.html.notFulltext") return "arXiv 返回的页面没有 HTML 全文。";
  if (diagnostic.stage === "publish") return "无法发布正文，已保留工程。";
  if (key.startsWith("arxiv.convert.")) return "无法将 arXiv HTML 转为可读正文。";
  return `arXiv ${action}未完成。`;
}
