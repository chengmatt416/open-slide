// Sends a zipped deck folder to the dev server, which unpacks it into
// `slides/<id>/` and answers with the new id.
export async function importDeckArchive(archive: Blob, fileName: string): Promise<string> {
  const res = await fetch(`/__import?name=${encodeURIComponent(fileName)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/zip' },
    body: archive,
  });
  const body = (await res.json().catch(() => ({}))) as { slideId?: unknown; error?: unknown };
  if (!res.ok || typeof body.slideId !== 'string') {
    throw new Error(typeof body.error === 'string' ? body.error : `HTTP ${res.status}`);
  }
  return body.slideId;
}

// PowerPoint and PDF files are converted in the browser, which has the DOM and
// canvas APIs the converters need, and sent on as a deck folder.
export async function importDeckFile(file: File): Promise<string> {
  const kind = file.name.match(/\.(pptx|pdf)$/i)?.[1].toLowerCase();
  if (!kind) return importDeckArchive(file, file.name);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const deck =
    kind === 'pdf'
      ? await (await import('./import-pdf')).importPdf(bytes)
      : await (await import('./import-pptx')).importPptx(bytes);
  const title = file.name.slice(0, -kind.length - 1);
  return importDeckArchive(deck.archive(title, title), file.name);
}
