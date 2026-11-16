import type { ProviderId } from '../../shared/types';
import { imageUrl } from '../lib/api';
import { Icon } from './Icon';

interface ArtworkProps {
    url?: string;
    provider?: ProviderId;
    alt?: string;
    className?: string;
    rounded?: 'sm' | 'md' | 'lg' | 'xl';
}

export function Artwork({ url, provider, alt = '', className = '', rounded = 'md' }: ArtworkProps) {
    const source = imageUrl(url);
    return (
        <div className={`artwork artwork-${rounded} artwork-${provider ?? 'none'} ${className}`}>
            <div className="artwork-fallback">
                <Icon name="music" size={22} />
            </div>
            {source ? (
                <img
                    key={source}
                    src={source}
                    alt={alt}
                    loading="lazy"
                    draggable={false}
                    onError={(event) => {
                        event.currentTarget.style.display = 'none';
                    }}
                />
            ) : null}
        </div>
    );
}
