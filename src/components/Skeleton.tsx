export function SkeletonRows({ count = 6 }: { count?: number }) {
    return (
        <div className="skeleton-list" aria-hidden="true">
            {Array.from({ length: count }, (_value, index) => (
                <div className="skeleton-row" key={index}>
                    <div className="skeleton skeleton-art" />
                    <div className="skeleton-lines">
                        <div className="skeleton skeleton-line skeleton-line-lg" />
                        <div className="skeleton skeleton-line skeleton-line-sm" />
                    </div>
                </div>
            ))}
        </div>
    );
}

export function SkeletonCards({ count = 8 }: { count?: number }) {
    return (
        <div className="card-grid" aria-hidden="true">
            {Array.from({ length: count }, (_value, index) => (
                <div className="skeleton-card" key={index}>
                    <div className="skeleton skeleton-cover" />
                    <div className="skeleton skeleton-line skeleton-line-lg" />
                    <div className="skeleton skeleton-line skeleton-line-sm" />
                </div>
            ))}
        </div>
    );
}
