// Provided by the `townAssets` plugin in vite.config.ts (Phase 3.18.2B).
declare module 'virtual:town-assets' {
  /** Where to load the town from, in order. Production: one content-hashed, immutable URL. Development: the `public/` files. */
  export const TOWN_URLS: string[];
  /** The model's content hash in a production build; 'dev' in development; 'missing' if the file is absent. */
  export const TOWN_VERSION: string;
}
