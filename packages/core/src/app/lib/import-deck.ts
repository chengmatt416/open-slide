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
