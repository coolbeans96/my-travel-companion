/*
 * Reading PDF tickets on the phone (nothing is uploaded): their text, and
 * pictures of their pages for the full-screen viewer.
 * The PDF reader is large, so it loads only the first time it's needed.
 */
async function openPdf(blob: Blob) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const worker = (await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  return pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) });
}

export async function pdfText(blob: Blob, maxPages = 4): Promise<string> {
  const task = await openPdf(blob);
  const doc = await task.promise;
  const lines: string[] = [];
  for (let i = 1; i <= Math.min(doc.numPages, maxPages); i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    let line = '';
    for (const it of content.items) {
      if (!('str' in it)) continue;
      line += it.str;
      if (it.hasEOL) {
        lines.push(line);
        line = '';
      } else line += ' ';
    }
    if (line.trim()) lines.push(line);
  }
  await task.destroy();
  return lines.join('\n');
}

/** How much to enlarge a page so it stays sharp at this screen width, kept within memory limits. */
export function pageScale(pageWidth: number, cssWidth: number, pixelRatio: number): number {
  const s = (cssWidth * Math.max(1, pixelRatio)) / pageWidth;
  // Sharp enough for barcodes, but never more than 3x, nor a canvas wider than 2400 px.
  return Math.max(0.5, Math.min(s, 3, 2400 / pageWidth));
}

export interface PdfPages {
  /** One picture (object URL) per page drawn. */
  urls: string[];
  /** Pages in the file, which can be more than were drawn. */
  total: number;
}

/** Draw a PDF's pages as pictures, at most maxPages of them. Revoke the urls when done. */
export async function pdfPages(blob: Blob, cssWidth: number, maxPages = 10): Promise<PdfPages> {
  const task = await openPdf(blob);
  const urls: string[] = [];
  try {
    const doc = await task.promise;
    for (let i = 1; i <= Math.min(doc.numPages, maxPages); i++) {
      const page = await doc.getPage(i);
      const viewport = page.getViewport({ scale: pageScale(page.getViewport({ scale: 1 }).width, cssWidth, window.devicePixelRatio) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      await page.render({ canvas, viewport }).promise;
      const png = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
      if (png) urls.push(URL.createObjectURL(png));
      canvas.width = canvas.height = 0;
    }
    return { urls, total: doc.numPages };
  } catch (e) {
    for (const u of urls) URL.revokeObjectURL(u);
    throw e;
  } finally {
    await task.destroy();
  }
}
