declare module 'jsdom' {
  export class JSDOM {
    constructor(html?: string);
    readonly window: {
      document: Document;
      Event: typeof Event;
      AbortController: typeof AbortController;
      close(): void;
      [key: string]: unknown;
    };
  }
}
