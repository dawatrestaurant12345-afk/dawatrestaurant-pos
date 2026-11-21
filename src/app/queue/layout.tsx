import type { Metadata } from 'next';
import { requirePageRole } from '@/server/pageAuth';
import Shell from './shell';
import '@/styles/queue.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Queue Manager' };

// Server-side guard: the queue manager at the door, plus admin, manager and waiters.
export default async function Layout({ children }: { children: React.ReactNode }) {
  await requirePageRole(['queue_manager', 'admin', 'manager', 'waiter']);
  return <Shell>{children}</Shell>;
}
