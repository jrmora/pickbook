import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', loadComponent: () => import('./browse').then((m) => m.Browse), title: 'PickBook' },
  { path: 'libro/:id', loadComponent: () => import('./book-detail').then((m) => m.BookDetail), title: 'PickBook · Libro' },
  { path: 'autor/:id', loadComponent: () => import('./author-detail').then((m) => m.AuthorDetail), title: 'PickBook · Autor' },
  { path: '**', redirectTo: '' },
];
