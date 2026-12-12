import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Browse } from './browse';
import { Book } from './models';
import { PrefsService } from './prefs.service';

const book = (id: string, extra: Partial<Book> = {}): Book => ({
  id,
  title: `Libro ${id}`,
  category: 'novela',
  subgenres: [],
  audience: 'adult',
  libraries: ['Gabrielle-Roy'],
  copies: 1,
  catalogUrl: '',
  ...extra,
});

describe('Browse', () => {
  it('hides later saga volumes in spoiler-free mode', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([{ path: '**', component: Browse }])],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(Browse);
    http.expectOne('data/books.json').flush([
      book('1', { series: { name: 'S', position: 1 } }),
      book('2', { series: { name: 'S', position: 2, readAfter: ['1'] } }),
      book('3'),
    ]);
    http.expectOne('data/authors.json').flush([]);
    http.expectOne('data/meta.json').flush({ generatedAt: '', categories: [], libraries: [] });

    const browse = fixture.componentInstance as unknown as { setParam(k: string, v: string): void; results(): Book[] };
    browse.setParam('saga', 'start');
    await fixture.whenStable();
    expect(browse.results().map((b) => b.id).sort()).toEqual(['1', '3']);
  });

  it('hides or keeps only books marked as read', async () => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([{ path: '**', component: Browse }])],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(Browse);
    http.expectOne('data/books.json').flush([book('1'), book('2')]);
    http.expectOne('data/authors.json').flush([]);
    http.expectOne('data/meta.json').flush({ generatedAt: '', categories: [], libraries: [] });
    TestBed.inject(PrefsService).toggleRead('2');

    const browse = fixture.componentInstance as unknown as { setParam(k: string, v: string): void; results(): Book[] };
    browse.setParam('read', 'hide');
    await fixture.whenStable();
    expect(browse.results().map((b) => b.id)).toEqual(['1']);
    browse.setParam('read', 'only');
    await fixture.whenStable();
    expect(browse.results().map((b) => b.id)).toEqual(['2']);
    expect(JSON.parse(localStorage.getItem('pickbook-read')!)).toEqual(['2']);
  });
});
