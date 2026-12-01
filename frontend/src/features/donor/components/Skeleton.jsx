// Grey placeholder blocks shown while data loads. Candidate to move to shared later.
//   <Skeleton className="h-6 w-40" />      <SkeletonCards count={3} />

export default function Skeleton({ className = '' }) {
  return <div className={`animate-pulse rounded-md bg-gray-200 ${className}`} aria-hidden />;
}

/** A stack of card-shaped placeholders, announced once as "Loading". */
export function SkeletonCards({ count = 3, className = 'h-24' }) {
  return (
    <div className="space-y-3" role="status" aria-label="Loading">
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} className={`w-full ${className}`} />
      ))}
    </div>
  );
}
