import { requirePageRole } from '@/server/pageAuth';

export const dynamic = 'force-dynamic';

// Reports: the admin and the manager (Staff and Settings stay admin-only).
export default async function Layout({ children }: { children: React.ReactNode }) {
  await requirePageRole(['admin', 'manager']);
  return children;
}
