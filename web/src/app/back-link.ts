import { Location } from '@angular/common';
import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';

@Component({
  selector: 'app-back-link',
  template: `<button type="button" class="back" aria-label="Volver" title="Volver" (click)="back()">←</button>`,
})
export class BackLink {
  private readonly router = inject(Router);
  private readonly location = inject(Location);

  back() {
    // Only go back in history when the previous page belongs to the app; otherwise open the catalogue.
    if (this.router.lastSuccessfulNavigation()?.previousNavigation) this.location.back();
    else this.router.navigateByUrl('/');
  }
}
