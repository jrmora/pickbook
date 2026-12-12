import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CatalogService } from './catalog.service';
import { PrefsService } from './prefs.service';
import { Book } from './models';

const PALETTE = ['#7b4b94', '#2f6f73', '#a4553a', '#3d5a80', '#6b705c', '#9c4f6b', '#4a6f3a', '#8a6d2f'];

@Component({
  selector: 'app-book-card',
  imports: [RouterLink],
  template: `
    @let b = book();
    @let read = prefs.isRead(b.id);
    <article class="card" [class.read]="read">
      <a class="cover" [routerLink]="['/libro', b.id]" [attr.aria-label]="b.title">
        @if (b.cover) {
          <img [src]="b.cover" [alt]="'Portada de ' + b.title" [attr.loading]="eager() ? 'eager' : 'lazy'" (error)="b.cover = undefined" />
        } @else {
          <div class="fallback" [style.background]="color()">
            <span>{{ b.title }}</span>
          </div>
        }
        @if (b.series) {
          <span class="badge" [title]="b.series.name">
            {{ b.series.position ? 'Saga · nº ' + b.series.position : 'Saga' }}
          </span>
        }
      </a>
      <button
        type="button"
        class="read-toggle"
        [class.on]="read"
        [attr.aria-pressed]="read"
        [disabled]="!prefs.readReady()"
        [attr.aria-label]="(read ? 'Marcar como no leído: ' : 'Marcar como leído: ') + b.title"
        [title]="read ? 'Leído · marcar como no leído' : 'Marcar como leído'"
        (click)="prefs.toggleRead(b.id)"
      >✓</button>
      @let wanted = prefs.isWanted(b.id);
      <button
        type="button"
        class="want-toggle"
        [class.on]="wanted"
        [attr.aria-pressed]="wanted"
        [disabled]="!prefs.wantReady()"
        [attr.aria-label]="(wanted ? 'Quitar de Quiero leer: ' : 'Añadir a Quiero leer: ') + b.title"
        [title]="wanted ? 'Quitar de Quiero leer' : 'Añadir a Quiero leer'"
        (click)="prefs.toggleWant(b.id)"
      >{{ wanted ? '♥' : '♡' }}</button>
      <div class="body">
        <a class="title" [routerLink]="['/libro', b.id]">{{ b.title }}</a>
        @if (b.authorId) {
          <a class="author" [routerLink]="['/autor', b.authorId]">{{ b.authorName }}</a>
        } @else if (b.authorName) {
          <span class="author">{{ b.authorName }}</span>
        }
        <div class="chips">
          @for (s of b.subgenres.slice(0, 2); track s) {
            <span class="chip">{{ catalog.subgenreLabel(s) }}</span>
          }
          @if (!b.subgenres.length) {
            <span class="chip muted">{{ catalog.categoryLabel(b.category) }}</span>
          }
        </div>
        @if (readAfterTitle(); as before) {
          <p class="warn">Lee antes: {{ before }}</p>
        }
        <p class="libs">{{ b.libraries.length === 1 ? b.libraries[0] : b.libraries.length + ' bibliotecas' }}</p>
      </div>
    </article>
  `,
})
export class BookCard {
  protected readonly catalog = inject(CatalogService);
  protected readonly prefs = inject(PrefsService);
  readonly book = input.required<Book>();
  readonly eager = input(false);

  protected readonly color = computed(() => {
    let h = 0;
    for (const ch of this.book().title) h = (h * 31 + ch.charCodeAt(0)) | 0;
    return PALETTE[Math.abs(h) % PALETTE.length];
  });

  protected readonly readAfterTitle = computed(() => {
    const s = this.book().series;
    if (s?.readAfter?.length) {
      const id = s.readAfter.filter((x) => !this.prefs.isRead(x)).at(-1);
      return id ? (this.catalog.bookById().get(id)?.title ?? null) : null;
    }
    return s?.readAfterMissing?.at(-1) ?? null;
  });
}
