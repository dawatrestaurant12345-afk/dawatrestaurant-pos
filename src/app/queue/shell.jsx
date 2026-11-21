'use client';

import { Suspense } from 'react';
import ProtectedRoute from '@/components/shared/ProtectedRoute';
import { SocketProvider } from '@/context/SocketContext';

export default function Shell({ children }) {
  // Suspense: the shared router hooks read the URL's search params
  return (
    <Suspense>
      <ProtectedRoute roles={['queue_manager', 'admin', 'manager', 'waiter']}>
        <SocketProvider role="queue">{children}</SocketProvider>
      </ProtectedRoute>
    </Suspense>
  );
}
