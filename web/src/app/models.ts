export interface SeriesWork {
  position: number;
  title: string;
  bookId?: string;
}

export interface SeriesInfo {
  name: string;
  position?: number;
  total?: number;
  /** Book IDs (available in Spanish) that should be read before this one. */
  readAfter?: string[];
  /** Titles that should be read before but are not available in Spanish here. */
  readAfterMissing?: string[];
  note?: string;
  works?: SeriesWork[];
  source?: string;
}

export interface Edition {
  id: string;
  year?: number;
  publisher?: string;
  isbn?: string;
  libraries: string[];
  catalogUrl: string;
}

export interface Book {
  id: string;
  title: string;
  subtitle?: string;
  originalTitle?: string;
  authorId?: string;
  authorName?: string;
  contributors?: string;
  year?: number;
  publisher?: string;
  pages?: number;
  isbn?: string;
  cover?: string;
  coverSource?: string;
  coverAlternative?: boolean;
  synopsis?: string;
  /** Language of the source synopsis; when it is not Spanish, `synopsis` holds an AI translation. */
  synopsisLang?: 'es' | 'fr' | 'en';
  /** Source text when `synopsis` is a translation. */
  synopsisOriginal?: string;
  longerCatalogSynopsisUrl?: string;
  lgbtiSource?: { name: string; url: string };
  films?: { id: string; title: string; year?: number; work: string }[];
  category: string;
  subgenres: string[];
  browseFilters?: string[];
  audience: 'adult' | 'teen' | 'child';
  libraries: string[];
  copies: number;
  series?: SeriesInfo;
  rating?: { average: number; count: number; score?: number };
  catalogUrl: string;
  /** Present only when the catalogue holds several editions of this work. */
  editions?: Edition[];
}

export interface OtherBook {
  title: string;
  language: string;
  year?: number;
  url: string;
}

export interface Author {
  id: string;
  name: string;
  displayName: string;
  lifespan?: string;
  description?: string;
  bio?: string;
  photo?: string;
  wikipedia?: string;
  otherBooks: OtherBook[];
}

export interface Subgenre {
  id: string;
  label: string;
  count: number;
}

export interface Category {
  id: string;
  label: string;
  icon: string;
  count: number;
  subgenres?: Subgenre[];
}

export interface Library {
  name: string;
  count: number;
}

export interface Meta {
  generatedAt: string;
  categories: Category[];
  browseFilters?: Category[];
  libraries: Library[];
}
