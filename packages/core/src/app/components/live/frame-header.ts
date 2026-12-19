export function withRevision(jpeg: ArrayBuffer, revision: number) {
  const bytes = new Uint8Array(jpeg.byteLength + 4);
  new DataView(bytes.buffer).setUint32(0, revision);
  bytes.set(new Uint8Array(jpeg), 4);
  return bytes.buffer;
}
