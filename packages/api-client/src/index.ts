export {
  type BookselfClient,
  createBookselfClient,
  type CreateBookselfClientOptions,
} from './client.ts';
export type { components, paths } from './generated/schema.ts';
export {
  discoverMediaCatalog,
  MEDIA_CATALOG_UNAVAILABLE,
  type MediaCatalogOptions,
  searchMediaCatalog,
} from './media-catalog.ts';
