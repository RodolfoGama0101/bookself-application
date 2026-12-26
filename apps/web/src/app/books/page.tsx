import type { Metadata } from 'next';
import { BooksPageClient } from '@/components/books/books-page-client';

export const metadata: Metadata = {
  title: 'Livros',
  robots: { index: false, follow: false },
};

export default function BooksPage() {
  return <BooksPageClient />;
}
