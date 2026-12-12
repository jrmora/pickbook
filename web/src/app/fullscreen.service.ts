import { DOCUMENT } from '@angular/common';
import { inject, Injectable, signal } from '@angular/core';

// Older Silk (Fire tablets) and Safari only expose the webkit-prefixed API.
interface LegacyDocument extends Document {
  webkitFullscreenEnabled?: boolean;
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}
interface LegacyElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

@Injectable({ providedIn: 'root' })
export class FullscreenService {
  private readonly doc = inject(DOCUMENT) as LegacyDocument;

  readonly supported = !!(this.doc.fullscreenEnabled || this.doc.webkitFullscreenEnabled);
  readonly active = signal(this.current());
  readonly error = signal<string | null>(null);

  constructor() {
    const sync = () => this.active.set(this.current());
    this.doc.addEventListener('fullscreenchange', sync);
    this.doc.addEventListener('webkitfullscreenchange', sync);
  }

  async toggle() {
    this.error.set(null);
    const root = this.doc.documentElement as LegacyElement;
    try {
      if (this.current()) {
        await (this.doc.exitFullscreen ? this.doc.exitFullscreen() : this.doc.webkitExitFullscreen?.());
      } else {
        await (root.requestFullscreen ? root.requestFullscreen() : root.webkitRequestFullscreen?.());
      }
    } catch (e) {
      this.error.set(`No se pudo cambiar el modo de pantalla completa. ${(e as Error).message}`);
    } finally {
      this.active.set(this.current());
    }
  }

  private current(): boolean {
    return !!(this.doc.fullscreenElement ?? this.doc.webkitFullscreenElement);
  }
}
