import { PNG } from "pngjs";
import { inspectRasterHeader } from "../shared/raster-image.js";

export function inspectRasterImage(bytes: Buffer): ReturnType<typeof inspectRasterHeader> {
  const image = inspectRasterHeader(bytes);
  if (image.status === "ok" && image.ext === "png") {
    try {
      PNG.sync.read(bytes);
    } catch {
      return { status: "invalid" };
    }
  }
  return image;
}
