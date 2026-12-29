import React from 'react';
import { PostSkeleton } from '../common/LoadingSkeleton.tsx';

interface PageSkeletonProps {
  postCount?: number;
}

export const PageSkeleton: React.FC<PageSkeletonProps> = ({
  postCount = 3,
}) => {
  return (
    <div className="flex flex-col min-h-screen p-4">
      <div className="sticky top-0 z-20 backdrop-blur-xl border-b bg-[#090B10]/85 border-white/[0.08] px-4 py-3">
        <div className="flex items-center gap-2">
          <div className="h-6 w-32 bg-white/[0.08] rounded animate-pulse" />
          <div className="h-4 w-16 bg-white/[0.06] rounded animate-pulse" />
        </div>
      </div>
      <div className="flex-1 overflow-y-auto divide-y divide-white/[0.06] p-4 space-y-4">
        {Array.from({ length: postCount }).map((_, i) => (
          <div key={i} className="flex flex-col gap-3 animate-pulse">
            <div className="flex gap-3">
              <div className="h-10 w-10 rounded-full bg-white/[0.08] shrink-0" />
              <div className="flex-1 space-y-2 min-w-0">
                <div className="h-4 w-3/4 bg-white/[0.06] rounded" />
                <div className="h-4 w-full bg-white/[0.04] rounded" />
              </div>
            </div>
            <div className="h-4 w-1/2 bg-white/[0.06] rounded" />
            <div className="h-16 w-full bg-white/[0.04] rounded" />
          </div>
        ))}
      </div>
    </div>
  );
};
