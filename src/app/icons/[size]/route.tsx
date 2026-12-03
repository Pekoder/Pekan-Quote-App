import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

const SIZES: Record<string, number> = { "192": 192, "512": 512, "180": 180, badge: 96 };

/** PNG app icons for the PWA manifest and notifications, rendered from public/icon.svg. */
export async function GET(_req: Request, { params }: { params: Promise<{ size: string }> }) {
  const { size: key } = await params;
  const size = SIZES[key];
  if (!size) return new Response("Not found", { status: 404 });

  if (key === "badge") {
    // Android badges must be monochrome with transparency.
    return new ImageResponse(
      (
        <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <div style={{ width: 72, height: 72, borderRadius: 36, border: "10px solid white", display: "flex" }} />
        </div>
      ),
      { width: size, height: size, headers: { "Cache-Control": "public, max-age=86400" } },
    );
  }

  const svg = await readFile(join(process.cwd(), "public", "icon.svg"), "utf8");
  const src = `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: "#050f2a" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} width={size} height={size} alt="" />
      </div>
    ),
    { width: size, height: size, headers: { "Cache-Control": "public, max-age=86400" } },
  );
}
