import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { Book } from './models';

interface SearchDocument {
  key?: string;
  title?: string;
  author_name?: string[];
  cover_i?: number;
}

interface SearchResponse {
  numFound: number;
  docs: SearchDocument[];
}

export interface AlternateCover {
  url: string;
  source: string;
}

function normalize(value: string): string {
  return value.normalize('NFKD').replace(/[^\x00-\x7F]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

@Injectable({ providedIn: 'root' })
export class CoverLookupService {
  private readonly http = inject(HttpClient);

  async find(book: Book): Promise<AlternateCover | null> {
    const title = normalize(book.title);
    const authorName = book.authorName ?? '';
    const author = normalize(authorName);
    const subtitle = normalize(book.subtitle ?? '');
    if (title.length < 8 || !author || (subtitle && !['novela', 'novelas', 'cuentos', 'relatos', 'poesia', 'unanovela'].includes(subtitle)) || book.series?.position) {
      return null;
    }

    const params = new HttpParams()
      .set('title', book.title)
      .set('author', authorName)
      .set('fields', 'key,title,author_name,cover_i')
      .set('limit', 100);
    const response = await firstValueFrom(this.http.get<SearchResponse>('https://openlibrary.org/search.json', { params }));
    if (!Array.isArray(response.docs) || !Number.isInteger(response.numFound) || response.numFound < 0) {
      throw new Error('Invalid Open Library search response');
    }
    if (response.numFound > response.docs.length) return null;

    const matches = new Map<string, number | null>();
    for (const doc of response.docs) {
      if (typeof doc.key !== 'string' || !/^\/works\/OL\d+W$/.test(doc.key) ||
          typeof doc.title !== 'string' || normalize(doc.title) !== title ||
          !Array.isArray(doc.author_name) || !doc.author_name.some((name) => typeof name === 'string' && normalize(name) === author)) continue;
      if (typeof doc.cover_i === 'number' && Number.isSafeInteger(doc.cover_i) && doc.cover_i > 0) {
        matches.set(doc.key, doc.cover_i);
      } else if (!matches.has(doc.key)) {
        matches.set(doc.key, null);
      }
    }
    if (matches.size !== 1) return null;
    const [work, coverId] = [...matches][0];
    if (coverId === null) return null;
    return {
      url: `https://covers.openlibrary.org/b/id/${coverId}-M.jpg`,
      source: `https://openlibrary.org${work}`,
    };
  }
}
