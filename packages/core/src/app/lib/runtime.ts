/** Built with `open-slide build --hosted`: a backend serves decks and saves edits. */
export const hosted: boolean = import.meta.env.OPEN_SLIDE_HOSTED === true;

/** A server saves edits made in the app, so editing UI is shown. */
export const editable: boolean = import.meta.env.DEV || hosted;
