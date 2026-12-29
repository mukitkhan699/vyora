import React, { Suspense } from 'react';
import { PageSkeleton } from './SuspenseFallback.tsx';

const NotificationsView = React.lazy(() => import('../notifications/NotificationsView.tsx'));

interface LazyNotificationsViewProps {
  onPostClick?: (postId: string) => void;
  onUserClick?: (username: string) => void;
}

export const LazyNotificationsView: React.FC<LazyNotificationsViewProps> = ({
  onPostClick,
  onUserClick,
}) => {
  return (
    <Suspense fallback={<PageSkeleton postCount={3} />}>
      <NotificationsView
        onPostClick={(id) => onPostClick?.(id)}
        onUserClick={onUserClick}
      />
    </Suspense>
  );
};
