import { Component, inject } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { CatalogService } from './catalog.service';
import { FullscreenService } from './fullscreen.service';
import { PrefsService } from './prefs.service';
import { ReadSyncService } from './read-sync.service';

@Component({
  imports: [RouterOutlet, RouterLink],
  selector: 'app-root',
  template: `
    <header class="topbar">
      <a routerLink="/" class="brand">📚 PickBook</a>
      <span class="tools">
        @if (sync.user(); as user) {
          @let accountName = user.displayName || user.email || 'Google';
          <button type="button" class="account-btn" (click)="sync.logout()" [disabled]="sync.pending()"
            [attr.aria-label]="'Cerrar sesión de ' + accountName"
            [title]="'Cerrar sesión de ' + accountName">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              <circle cx="12" cy="8" r="4" />
              <path d="M4 21a8 8 0 0 1 16 0" />
            </svg>
            <span class="account-label">{{ accountName }} · Salir</span>
          </button>
        } @else {
          <button type="button" class="icon-btn" aria-label="Entrar con Google" title="Entrar con Google" (click)="sync.login()">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              <circle cx="12" cy="8" r="4" />
              <path d="M4 21a8 8 0 0 1 16 0" />
            </svg>
          </button>
        }
        @let dark = prefs.theme() === 'dark';
        <button
          type="button"
          class="icon-btn"
          [attr.aria-pressed]="dark"
          [attr.aria-label]="dark ? 'Cambiar a claro' : 'Cambiar a oscuro'"
          [title]="dark ? 'Cambiar a claro' : 'Cambiar a oscuro'"
          (click)="prefs.toggleTheme()"
        >
          <span aria-hidden="true">{{ dark ? '☀' : '☾' }}</span>
        </button>
        @if (fullscreen.supported) {
          @let fs = fullscreen.active();
          <button
            type="button"
            class="icon-btn"
            [attr.aria-pressed]="fs"
            [attr.aria-label]="fs ? 'Salir de pantalla completa' : 'Pantalla completa'"
            [title]="fs ? 'Salir de pantalla completa' : 'Pantalla completa'"
            (click)="fullscreen.toggle()"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              @if (fs) {
                <path d="M3 8h5V3m8 0v5h5M8 21v-5H3m13 5v-5h5" />
              } @else {
                <path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5" />
              }
            </svg>
          </button>
        }
      </span>
    </header>
    @for (w of [prefs.warning(), fullscreen.error(), sync.error()]; track $index) {
      @if (w) {
        <p class="banner" role="status">{{ w }}</p>
      }
      @if (sync.pending()) {
        <p class="banner" role="status">Sincronizando cambios; mantén esta página abierta.</p>
      }
    }
    <main><router-outlet /></main>
    <footer class="foot">
      Datos: catálogo de la Bibliothèque de Québec, Open Library y Wikipedia.
      @if (catalog.meta(); as m) {
        Actualizado el {{ m.generatedAt }}.
      }
      La disponibilidad en tiempo real está en el catálogo.
      @if (sync.user()) {
        Las listas « leído » y « quiero leer » se sincronizan con tu cuenta de Google.
      } @else {
        Las listas « leído » y « quiero leer » se guardan en este navegador. Entra con Google para sincronizarlas.
      }
    </footer>
  `,
})
export class App {
  protected readonly catalog = inject(CatalogService);
  protected readonly prefs = inject(PrefsService);
  protected readonly fullscreen = inject(FullscreenService);
  protected readonly sync = inject(ReadSyncService);
}
