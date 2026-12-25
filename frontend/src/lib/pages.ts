// The three pages behind "Page" in the display options. The Console keeps the same list in its own HTML.
export type PageId = 'chat' | 'poc' | 'console';

export const PAGE_OPTIONS: { id: PageId; label: string; href: string }[] = [
  { id: 'chat', label: 'Chat', href: '/' },
  { id: 'poc', label: 'POC', href: '/poc' },
  { id: 'console', label: 'Console', href: '/console/' },
];
