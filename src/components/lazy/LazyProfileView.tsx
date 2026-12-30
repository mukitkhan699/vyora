import React, { Suspense } from 'react';
import { PageSkeleton } from './SuspenseFallback.tsx';

const ProfileView = React.lazy(() => import('../profile/ProfileView.tsx').then((mod) => ({ default: mod.ProfileView })));

interface LazyProfileViewProps {
  username?: string;
  onBack: () => void;
  onPostClick: (post: any) => void;
  onReplyClick: (post: any) => void;
  onUserClick: (username: string) => void;
  onTagClick: (tag: string) => void;
}

export const LazyProfileView: React.FC<LazyProfileViewProps> = ({
  username,
  onBack,
  onPostClick,
  onReplyClick,
  onUserClick,
  onTagClick,
}) => {
  return (
    <Suspense fallback={<PageSkeleton postCount={3} />}>
      <ProfileView
        username={username}
        onBack={onBack}
        onPostClick={onPostClick}
        onReplyClick={onReplyClick}
        onUserClick={onUserClick}
        onTagClick={onTagClick}
      />
    </Suspense>
  );
};
