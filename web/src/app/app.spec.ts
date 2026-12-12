import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { vi } from 'vitest';
import { App } from './app';
import { Browse } from './browse';
import { BookDetail } from './book-detail';
import { CatalogService } from './catalog.service';
import { FullscreenService } from './fullscreen.service';
import { Book } from './models';
import { PrefsService } from './prefs.service';
import { ReadSyncService } from './read-sync.service';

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

describe('App header', () => {
  it('keeps account actions accessible without the tagline', () => {
    const user = signal<{ displayName: string | null; email: string | null } | null>(null);
    const login = vi.fn();
    const logout = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: CatalogService, useValue: { meta: signal(null) } },
        { provide: PrefsService, useValue: { warning: signal(null), theme: signal('dark'), toggleTheme: vi.fn() } },
        { provide: FullscreenService, useValue: { error: signal(null), supported: true, active: signal(false), toggle: vi.fn() } },
        { provide: ReadSyncService, useValue: { user, pending: signal(false), error: signal(null), login, logout } },
      ],
    });
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const header: HTMLElement = fixture.nativeElement.querySelector('.topbar');
    expect(header.querySelector('.brand')?.textContent).toContain('PickBook');
    expect(header.textContent).not.toContain('Libros en español');
    header.querySelector<HTMLButtonElement>('[aria-label="Entrar con Google"]')?.click();
    expect(login).toHaveBeenCalledOnce();

    user.set({ displayName: 'Jaime', email: 'user@example.com' });
    fixture.detectChanges();
    const account = header.querySelector<HTMLButtonElement>('[aria-label="Cerrar sesión de Jaime"]');
    expect(account).not.toBeNull();
    account?.click();
    expect(logout).toHaveBeenCalledOnce();
  });
});

describe('Browse', () => {
  it('shows grouped genres, includes overlapping books and keeps old category links working', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([{ path: '**', component: Browse }])],
    });
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/?cat=misterio-thriller');
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(Browse);
    http.expectOne('data/books.json').flush([
      book('1', { subgenres: ['historica', 'thriller'], browseFilters: ['novela-historica', 'misterio-thriller', 'novela'] }),
      book('2', { subgenres: ['romantica'], browseFilters: ['romance', 'novela'] }),
      book('3', { category: 'historia', browseFilters: ['historia-divulgacion', 'historia'] }),
      book('4', { category: 'infantil', browseFilters: ['infantil'] }),
    ]);
    http.expectOne('data/authors.json').flush([]);
    http.expectOne('data/meta.json').flush({
      generatedAt: '',
      categories: [
        { id: 'novela', label: 'Novela y relatos', icon: 'N', count: 2,
          subgenres: [{ id: 'historica', label: 'Histórica', count: 1 }] },
        { id: 'historia', label: 'Historia y sociedad', icon: 'H', count: 1 },
      ],
      browseFilters: [
        { id: 'contemporanea', label: 'Novela contemporánea', icon: 'C', count: 1 },
        { id: 'infantil', label: 'Infantil', icon: 'I', count: 1 },
        { id: 'misterio-thriller', label: 'Misterio y thriller', icon: 'M', count: 1 },
        { id: 'novela', label: 'Todas las novelas y relatos', icon: 'N', count: 2 },
      ],
      libraries: [],
    });
    await fixture.whenStable();
    fixture.detectChanges();
    const browse = fixture.componentInstance as unknown as { results(): Book[] };
    expect(browse.results().map((b) => b.id)).toEqual(['1']);
    const buttons = fixture.nativeElement.querySelectorAll('[aria-label="Categorías"] button');
    expect(buttons[0].textContent.trim()).toBe('Todo');
    expect(buttons[1].textContent).toContain('Adultos');

    await router.navigateByUrl('/?cat=novela&sub=historica');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(browse.results().map((b) => b.id)).toEqual(['1']);
    expect(fixture.nativeElement.querySelector('[aria-label="Subgéneros"]').textContent).toContain('Histórica');

    await router.navigateByUrl('/?cat=historia');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(browse.results().map((b) => b.id)).toEqual(['3']);
    expect(fixture.nativeElement.querySelector('[aria-label="Categorías"] .active').textContent).toContain('Historia y sociedad');
  });

  it('groups the requested adult reading genres and keeps other novels and topics accessible', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([{ path: '**', component: Browse }])],
    });
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/?cat=lecturas-adultos');
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(Browse);
    http.expectOne('data/books.json').flush([
      book('1', { subgenres: ['historica', 'thriller'], browseFilters: ['novela', 'novela-historica', 'misterio-thriller'] }),
      book('2', { subgenres: ['clasicos'], browseFilters: ['novela'] }),
      book('3', { category: 'historia', browseFilters: ['historia', 'historia-divulgacion'] }),
      book('4', { category: 'infantil', audience: 'child', browseFilters: ['infantil'] }),
      book('5', { audience: 'teen', browseFilters: ['novela', 'misterio-thriller'] }),
      book('6', { category: 'arte', browseFilters: ['arte'] }),
      book('7', { category: 'juvenil', audience: 'teen', browseFilters: ['juvenil'] }),
    ]);
    http.expectOne('data/authors.json').flush([]);
    http.expectOne('data/meta.json').flush({
      generatedAt: '', libraries: [], categories: [
        { id: 'novela', label: 'Novela y relatos', icon: 'N', count: 3 },
        { id: 'infantil', label: 'Infantil', icon: 'I', count: 1 },
        { id: 'juvenil', label: 'Juvenil', icon: 'J', count: 1 },
        { id: 'historia', label: 'Historia y sociedad', icon: 'H', count: 1 },
        { id: 'arte', label: 'Arte y música', icon: 'A', count: 1 },
      ],
    });
    await fixture.whenStable();
    fixture.detectChanges();
    const host: HTMLElement = fixture.nativeElement;
    const browse = fixture.componentInstance as unknown as { results(): Book[] };
    expect(host.querySelectorAll('[aria-label="Categorías"] button')[2].textContent).toContain('Niños');
    expect(browse.results().map((b) => b.id)).toEqual(['1', '2', '3']);
    const subgenres = host.querySelectorAll('[aria-label="Subgéneros"] button');
    expect(subgenres).toHaveLength(12);
    expect(subgenres[1].textContent).toContain('Novela contemporánea');
    expect(subgenres[10].textContent).toContain('Espiritualidad y religión');
    expect(subgenres[11].textContent).toContain('Otras novelas y relatos');
    expect(subgenres[3].textContent).toContain('1');
    (subgenres[3] as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(browse.results().map((b) => b.id)).toEqual(['1']);
    await router.navigateByUrl('/?cat=lecturas-adultos&sub=otras-novelas');
    await fixture.whenStable();
    expect(browse.results().map((b) => b.id)).toEqual(['2']);
    await router.navigateByUrl('/?cat=otros-temas&sub=arte');
    await fixture.whenStable();
    expect(browse.results().map((b) => b.id)).toEqual(['6']);
    await router.navigateByUrl('/?cat=otros-temas&sub=juvenil');
    await fixture.whenStable();
    expect(browse.results().map((b) => b.id)).toEqual(['7']);
  });

  it('ignores the removed saga filter in old links', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([{ path: '**', component: Browse }])],
    });

    await TestBed.inject(Router).navigateByUrl('/?saga=start');
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(Browse);
    http.expectOne('data/books.json').flush([
      book('1', { series: { name: 'S', position: 1 } }),
      book('2', { series: { name: 'S', position: 2, readAfter: ['1'] } }),
      book('3'),
    ]);
    http.expectOne('data/authors.json').flush([]);
    http.expectOne('data/meta.json').flush({ generatedAt: '', categories: [], libraries: [] });

    const browse = fixture.componentInstance as unknown as { results(): Book[] };
    await fixture.whenStable();
    expect(browse.results().map((b) => b.id).sort()).toEqual(['1', '2', '3']);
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

    fixture.detectChanges();
    const group: HTMLElement = fixture.nativeElement.querySelector('[aria-label="Leídos"]');
    const buttons = group.querySelectorAll('button');
    expect(buttons).toHaveLength(3);
    buttons[1].click();
    await fixture.whenStable();
    fixture.detectChanges();
    const browse = fixture.componentInstance as unknown as { results(): Book[] };
    expect(browse.results().map((b) => b.id)).toEqual(['1']);
    expect(buttons[1].getAttribute('aria-pressed')).toBe('true');
    buttons[2].click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(browse.results().map((b) => b.id)).toEqual(['2']);
    expect(buttons[2].getAttribute('aria-pressed')).toBe('true');
    buttons[0].click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(browse.results().map((b) => b.id)).toEqual(['1', '2']);
    expect(JSON.parse(localStorage.getItem('pickbook-read')!)).toEqual(['2']);
  });

  it('adds and removes books from Quiero leer and filters the catalog', async () => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([{ path: '**', component: Browse }])],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(Browse);
    http.expectOne('data/books.json').flush([book('1'), book('2')]);
    http.expectOne('data/authors.json').flush([]);
    http.expectOne('data/meta.json').flush({ generatedAt: '', categories: [], libraries: [] });
    fixture.detectChanges();

    const host: HTMLElement = fixture.nativeElement;
    host.querySelector<HTMLButtonElement>('[aria-label="Añadir a Quiero leer: Libro 2"]')!.click();
    fixture.detectChanges();
    expect(JSON.parse(localStorage.getItem('pickbook-want')!)).toEqual(['2']);
    const filter = host.querySelector<HTMLButtonElement>('button[aria-label="Quiero leer"]')!;
    filter.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(host.querySelectorAll('app-book-card')).toHaveLength(1);
    expect(host.querySelector('app-book-card')?.textContent).toContain('Libro 2');
    expect(filter.getAttribute('aria-pressed')).toBe('true');
    host.querySelector<HTMLButtonElement>('[aria-label="Quitar de Quiero leer: Libro 2"]')!.click();
    fixture.detectChanges();
    expect(host.querySelectorAll('app-book-card')).toHaveLength(0);
    expect(TestBed.inject(PrefsService).isRead('2')).toBe(false);
  });

  it('resolves merged edition IDs and moves their « leído » mark to the merged book', () => {
    localStorage.setItem('pickbook-read', JSON.stringify(['old']));
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const http = TestBed.inject(HttpTestingController);
    const catalog = TestBed.inject(CatalogService);
    const editions = [
      { id: 'main', libraries: ['A'], catalogUrl: '' },
      { id: 'old', libraries: ['B'], catalogUrl: '' },
    ];
    http.expectOne('data/books.json').flush([book('main', { libraries: ['A', 'B'], editions })]);
    http.expectOne('data/authors.json').flush([]);
    http.expectOne('data/meta.json').flush({ generatedAt: '', categories: [], libraries: [] });

    expect(catalog.bookById().get('old')?.id).toBe('main');
    expect(TestBed.inject(PrefsService).isRead('main')).toBe(true);
    expect(JSON.parse(localStorage.getItem('pickbook-read')!)).toEqual(['main']);
  });
});

describe('BookDetail saga', () => {
  it('shows sourced related films only when available', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(BookDetail);
    fixture.componentRef.setInput('id', '1');
    http.expectOne('data/books.json').flush([
      book('1', { films: [{ id: 'Q167726', work: 'Q756866', title: 'Parque Jurásico', year: 1993 }] }),
      book('2'),
    ]);
    http.expectOne('data/authors.json').flush([]);
    http.expectOne('data/meta.json').flush({ generatedAt: '', categories: [], libraries: [] });
    fixture.detectChanges();
    const host: HTMLElement = fixture.nativeElement;
    expect(host.querySelector('.films')?.textContent).toContain('Parque Jurásico (1993)');
    expect(host.querySelector('.films a')?.getAttribute('href')).toBe('https://www.wikidata.org/wiki/Q167726');
    fixture.componentRef.setInput('id', '2');
    fixture.detectChanges();
    expect(host.querySelector('.films')).toBeNull();
  });

  it('shows an LGBTI topic label only for books that have evidence', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(BookDetail);
    fixture.componentRef.setInput('id', '1');
    http.expectOne('data/books.json').flush([
      book('1', { category: 'infantil', lgbtiSource: { name: 'Publisher', url: 'https://example.com/book' } }),
      book('2', { category: 'infantil' }),
    ]);
    http.expectOne('data/authors.json').flush([]);
    http.expectOne('data/meta.json').flush({ generatedAt: '', categories: [], libraries: [] });
    fixture.detectChanges();
    const host: HTMLElement = fixture.nativeElement;
    expect(host.querySelector('.topic-label')?.textContent?.trim()).toBe('Temática LGBTI');
    expect(host.querySelector('.topic-label a')).toBeNull();
    expect(host.querySelector('.detail-title')?.nextElementSibling?.classList.contains('topic-label')).toBe(true);
    expect(host.querySelector('.detail-title button')?.getAttribute('aria-label')).toBe('Volver');
    fixture.componentRef.setInput('id', '2');
    fixture.detectChanges();
    expect(host.querySelector('.topic-label')).toBeNull();
  });

  it('allows adding and removing a book from Quiero leer in its detail', () => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(BookDetail);
    fixture.componentRef.setInput('id', '1');
    http.expectOne('data/books.json').flush([book('1')]);
    http.expectOne('data/authors.json').flush([]);
    http.expectOne('data/meta.json').flush({ generatedAt: '', categories: [], libraries: [] });
    fixture.detectChanges();
    const button: HTMLButtonElement = fixture.nativeElement.querySelector('.want-btn');
    button.click();
    fixture.detectChanges();
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(TestBed.inject(PrefsService).isWanted('1')).toBe(true);
    button.click();
    expect(TestBed.inject(PrefsService).isWanted('1')).toBe(false);
  });

  it('searches for an alternate cover and links to a longer library synopsis', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(BookDetail);
    fixture.componentRef.setInput('id', '1');
    http.expectOne('data/books.json').flush([
      book('1', { title: 'Una historia', authorName: 'Autora Ejemplo', synopsis: 'Resumen',
        longerCatalogSynopsisUrl: 'https://library.example/book/1' }),
    ]);
    http.expectOne('data/authors.json').flush([]);
    http.expectOne('data/meta.json').flush({ generatedAt: '', categories: [], libraries: [] });
    fixture.detectChanges();

    const host: HTMLElement = fixture.nativeElement;
    expect(host.querySelector('a[href="https://library.example/book/1"]')).not.toBeNull();
    const search = [...host.querySelectorAll('button')].find((button) => button.textContent?.includes('Buscar portada'));
    expect(search).toBeDefined();
    search?.click();
    const request = http.expectOne((req) => req.url === 'https://openlibrary.org/search.json');
    expect(request.request.params.get('title')).toBe('Una historia');
    request.flush({ numFound: 1, docs: [{ key: '/works/OL1W', title: 'Una historia',
      author_name: ['Autora Ejemplo'], cover_i: 42 }] });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(host.querySelector('.detail-cover img')?.getAttribute('src')).toBe('https://covers.openlibrary.org/b/id/42-M.jpg');
    expect(host.querySelector('.detail-cover')?.textContent).toContain('Portada de otra edición');
  });

  it('does not use an ambiguous cover search result', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(BookDetail);
    fixture.componentRef.setInput('id', '1');
    http.expectOne('data/books.json').flush([book('1', { title: 'Una historia', authorName: 'Autora Ejemplo' })]);
    http.expectOne('data/authors.json').flush([]);
    http.expectOne('data/meta.json').flush({ generatedAt: '', categories: [], libraries: [] });
    fixture.detectChanges();
    const host: HTMLElement = fixture.nativeElement;
    [...host.querySelectorAll('button')].find((button) => button.textContent?.includes('Buscar portada'))?.click();
    http.expectOne((req) => req.url === 'https://openlibrary.org/search.json').flush({ numFound: 2, docs: [
      { key: '/works/OL1W', title: 'Una historia', author_name: ['Autora Ejemplo'], cover_i: 42 },
      { key: '/works/OL2W', title: 'Una historia', author_name: ['Autora Ejemplo'] },
    ] });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(host.querySelector('.detail-cover img')).toBeNull();
    expect(host.textContent).toContain('No se encontró una portada');
  });

  it('lets the reader retry after a broken cover and reports search failures', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(BookDetail);
    fixture.componentRef.setInput('id', '1');
    http.expectOne('data/books.json').flush([
      book('1', { title: 'Una historia', authorName: 'Autora Ejemplo', cover: 'https://example.com/cover.jpg' }),
    ]);
    http.expectOne('data/authors.json').flush([]);
    http.expectOne('data/meta.json').flush({ generatedAt: '', categories: [], libraries: [] });
    fixture.detectChanges();
    const host: HTMLElement = fixture.nativeElement;
    host.querySelector('.detail-cover img')?.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(host.querySelector('.detail-cover img')).toBeNull();
    [...host.querySelectorAll('button')].find((button) => button.textContent?.includes('Buscar portada'))?.click();
    http.expectOne((req) => req.url === 'https://openlibrary.org/search.json')
      .flush('Unavailable', { status: 429, statusText: 'Too Many Requests' });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(host.textContent).toContain('No se pudo buscar la portada');
  });

  it('identifies a cover from another edition and links to its source', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(BookDetail);
    fixture.componentRef.setInput('id', '1');
    http.expectOne('data/books.json').flush([
      book('1', { cover: 'https://covers.openlibrary.org/b/id/42-M.jpg',
        coverAlternative: true, coverSource: 'https://openlibrary.org/books/OL42M' }),
    ]);
    http.expectOne('data/authors.json').flush([]);
    http.expectOne('data/meta.json').flush({ generatedAt: '', categories: [], libraries: [] });
    fixture.detectChanges();
    await fixture.whenStable();

    const cover: HTMLElement = fixture.nativeElement.querySelector('.detail-cover');
    expect(cover.textContent).toContain('Portada de otra edición');
    expect(cover.querySelector('a')?.getAttribute('href')).toBe('https://openlibrary.org/books/OL42M');
  });

  it('shows the complete verified series with links only for known books', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(BookDetail);
    fixture.componentRef.setInput('id', '2');
    http.expectOne('data/books.json').flush([
      book('2', {
        series: {
          name: 'S', position: 2, total: 3, readAfterMissing: ['First'],
          works: [
            { position: 1, title: 'First' },
            { position: 2, title: 'Second', bookId: '2' },
            { position: 3, title: 'Third' },
          ],
        },
      }),
    ]);
    http.expectOne('data/authors.json').flush([]);
    http.expectOne('data/meta.json').flush({ generatedAt: '', categories: [], libraries: [] });
    fixture.detectChanges();
    await fixture.whenStable();

    const list: HTMLOListElement = fixture.nativeElement.querySelector('.saga-list');
    expect(list.querySelectorAll('li')).toHaveLength(3);
    expect(list.querySelectorAll('a')).toHaveLength(1);
    expect(list.textContent).toContain('First');
    expect(list.textContent).toContain('Third');
    expect(list.textContent).toContain('sin ficha en PickBook');
  });
});
