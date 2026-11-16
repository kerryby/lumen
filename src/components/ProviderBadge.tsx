import type { ProviderId } from '../../shared/types';
import { PROVIDER_LABELS } from '../../shared/types';

const SHORT: Record<ProviderId, string> = {
    youtube: 'YT',
    soundcloud: 'SC',
    spotify: 'Spotify',
    vk: 'VK',
    yandex: 'Яндекс',
};

interface ProviderBadgeProps {
    provider: ProviderId;
    compact?: boolean;
}

export function ProviderBadge({ provider, compact = false }: ProviderBadgeProps) {
    return (
        <span
            className={`provider-badge provider-${provider}`}
            title={PROVIDER_LABELS[provider]}
        >
            <span className="provider-dot" />
            {compact ? SHORT[provider] : PROVIDER_LABELS[provider]}
        </span>
    );
}
