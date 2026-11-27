import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/preview/$fileId")({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        const { readPreview } = await import("@/lib/collab/store.server");
        const result = await readPreview(params.fileId, request.headers.get("cookie"));
        if (!result.ok) {
          return new Response(result.message, {
            status: result.status,
            headers: { "content-type": "text/plain; charset=utf-8" },
          });
        }
        const copy = new Uint8Array(result.bytes.byteLength);
        copy.set(result.bytes);
        const url = new URL(request.url);
        if (url.searchParams.get("text") === "1" && result.mime === "application/pdf") {
          const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
          const doc = await getDocument({ data: copy, disableWorker: true } as Parameters<typeof getDocument>[0]).promise;
          const page = await doc.getPage(1);
          const content = await page.getTextContent();
          const text = content.items.map((item) => ("str" in item ? item.str : "")).join("");
          return new Response(text, {
            status: 200,
            headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "private, no-store" },
          });
        }
        return new Response(copy.buffer, {
          status: 200,
          headers: {
            "content-type": result.mime,
            "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(result.name)}`,
            "cache-control": "private, no-store",
          },
        });
      },
    },
  },
});
