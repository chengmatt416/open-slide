import { describe, expect, it } from 'vitest';
import { withRevision } from './frame-header';

describe('frame header', () => {
  it('prefixes the jpeg with the revision the room checks', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff]).buffer;
    const message = withRevision(jpeg, 0x01020304);
    const view = new DataView(message);
    expect(view.getUint32(0)).toBe(0x01020304);
    expect(view.getUint16(4)).toBe(0xffd8);
    expect(message.byteLength).toBe(7);
  });
});
