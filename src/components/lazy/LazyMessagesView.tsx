import React, { Suspense } from 'react';
import { PageSkeleton } from './SuspenseFallback.tsx';

const MessagesView = React.lazy(() => import('../messages/MessagesView.tsx').then((mod) => ({ default: mod.MessagesView })));

interface LazyMessagesViewProps {
  onOpenProfile: (username: string) => void;
}

export const LazyMessagesView: React.FC<LazyMessagesViewProps> = ({
  onOpenProfile,
}) => {
  return (
    <Suspense fallback={<PageSkeleton postCount={3} />}>
      <MessagesView onOpenProfile={onOpenProfile} />
    </Suspense>
  );
};
