type Drawable = ImageBitmap | HTMLImageElement;
type Listener = (frame: Drawable | null) => void;

async function decode(blob: Blob): Promise<Drawable> {
  if (typeof createImageBitmap === 'function') return createImageBitmap(blob);
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const release = (frame: Drawable | null) => {
  if (frame && 'close' in frame) frame.close();
};

export function createFrameBus() {
  const listeners = new Set<Listener>();
  let latest: Drawable | null = null;
  let issued = 0;
  let shown = 0;
  const show = (next: Drawable | null) => {
    const previous = latest;
    latest = next;
    for (const listener of listeners) listener(next);
    release(previous);
  };
  return {
    emit(blob: Blob) {
      const order = ++issued;
      decode(blob).then(
        (frame) => {
          if (order < shown) return release(frame);
          shown = order;
          show(frame);
        },
        () => {},
      );
    },
    clear() {
      shown = ++issued;
      show(null);
    },
    subscribe(listener: Listener) {
      listeners.add(listener);
      if (latest) listener(latest);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
export type FrameBus = ReturnType<typeof createFrameBus>;
