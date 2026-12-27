export default async function prepareElectron() {
  // Electron 44 在首次导入时下载并解压，两个测试进程不能同时安装到同一目录。
  await import("electron");
}
