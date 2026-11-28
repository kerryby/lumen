import type { ReactNode, SVGProps } from 'react';

export type IconName =
    | 'search'
    | 'library'
    | 'sparkles'
    | 'settings'
    | 'play'
    | 'pause'
    | 'next'
    | 'prev'
    | 'shuffle'
    | 'repeat'
    | 'repeatOne'
    | 'volume'
    | 'volumeX'
    | 'queue'
    | 'queueAdd'
    | 'equalizer'
    | 'close'
    | 'minimize'
    | 'maximize'
    | 'restore'
    | 'refresh'
    | 'heart'
    | 'heartFilled'
    | 'plus'
    | 'trash'
    | 'external'
    | 'check'
    | 'chevronDown'
    | 'user'
    | 'logout'
    | 'music'
    | 'headphones'
    | 'key'
    | 'disc'
    | 'speed'
    | 'spatial'
    | 'playNext';

const paths: Record<IconName, ReactNode> = {
    search: (
        <>
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.2-3.2" />
        </>
    ),
    library: (
        <>
            <path d="M6 4h13a1 1 0 0 1 1 1v15l-7.5-4.2L5 20V5a1 1 0 0 1 1-1Z" />
            <path d="M9 8h5" />
        </>
    ),
    sparkles: (
        <>
            <path d="m12 3 1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6Z" />
            <path d="m18.5 14 .9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9Z" />
            <path d="m5 15 .7 2.3L8 18l-2.3.7L5 21l-.7-2.3L2 18l2.3-.7Z" />
        </>
    ),
    settings: (
        <>
            <circle cx="12" cy="12" r="3.2" />
            <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.1-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 8.96 4.6 1.7 1.7 0 0 0 10 3.04V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V8.96a1.7 1.7 0 0 0 1.56 1.03H21a2 2 0 1 1 0 4h-.09A1.7 1.7 0 0 0 19.4 15Z" />
        </>
    ),
    play: <path d="M8 5.3v13.4L19 12Z" fill="currentColor" stroke="none" />,
    pause: (
        <>
            <rect x="7" y="5" width="3.6" height="14" rx="1" fill="currentColor" stroke="none" />
            <rect x="13.4" y="5" width="3.6" height="14" rx="1" fill="currentColor" stroke="none" />
        </>
    ),
    next: (
        <>
            <path d="M6 5.5v13l9.5-6.5Z" fill="currentColor" stroke="none" />
            <rect x="17" y="5" width="2.4" height="14" rx="1" fill="currentColor" stroke="none" />
        </>
    ),
    prev: (
        <>
            <path d="M18 5.5v13L8.5 12Z" fill="currentColor" stroke="none" />
            <rect x="4.6" y="5" width="2.4" height="14" rx="1" fill="currentColor" stroke="none" />
        </>
    ),
    shuffle: (
        <>
            <path d="M16 4h4v4" />
            <path d="M4 20 20 4" />
            <path d="M16 20h4v-4" />
            <path d="M4 4h4l3 3" />
            <path d="m14 14 6 6" />
        </>
    ),
    repeat: (
        <>
            <path d="m17 2 4 4-4 4" />
            <path d="M3 11V9a3 3 0 0 1 3-3h15" />
            <path d="m7 22-4-4 4-4" />
            <path d="M21 13v2a3 3 0 0 1-3 3H3" />
        </>
    ),
    repeatOne: (
        <>
            <path d="m17 2 4 4-4 4" />
            <path d="M3 11V9a3 3 0 0 1 3-3h15" />
            <path d="m7 22-4-4 4-4" />
            <path d="M21 13v2a3 3 0 0 1-3 3H3" />
            <path d="M11 10h1.5v4" />
        </>
    ),
    volume: (
        <>
            <path d="M11 5 6.5 8.8H3v6.4h3.5L11 19Z" />
            <path d="M15 8.5a5 5 0 0 1 0 7" />
            <path d="M17.8 6a8.5 8.5 0 0 1 0 12" />
        </>
    ),
    volumeX: (
        <>
            <path d="M11 5 6.5 8.8H3v6.4h3.5L11 19Z" />
            <path d="m16 9 5 6" />
            <path d="m21 9-5 6" />
        </>
    ),
    queue: (
        <>
            <path d="M4 6h11" />
            <path d="M4 12h11" />
            <path d="M4 18h7" />
            <path d="M18 12v7l3-1.8" />
        </>
    ),
    queueAdd: (
        <>
            <path d="M4 6h11" />
            <path d="M4 12h8" />
            <path d="M4 18h6" />
            <path d="M17 11v8" />
            <path d="M13 15h8" />
        </>
    ),
    equalizer: (
        <>
            <path d="M5 20V10" />
            <path d="M5 6V4" />
            <path d="M12 20v-4" />
            <path d="M12 12V4" />
            <path d="M19 20v-8" />
            <path d="M19 8V4" />
            <circle cx="5" cy="8" r="1.6" fill="currentColor" stroke="none" />
            <circle cx="12" cy="14" r="1.6" fill="currentColor" stroke="none" />
            <circle cx="19" cy="10" r="1.6" fill="currentColor" stroke="none" />
        </>
    ),
    close: (
        <>
            <path d="m6 6 12 12" />
            <path d="m18 6-12 12" />
        </>
    ),
    minimize: <path d="M5 12h14" />,
    maximize: <rect x="5" y="5" width="14" height="14" rx="2" />,
    restore: (
        <>
            <rect x="8" y="8" width="11" height="11" rx="2" />
            <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
        </>
    ),
    refresh: (
        <>
            <path d="M20 11a8 8 0 0 0-14.9-4" />
            <path d="M4 4v5h5" />
            <path d="M4 13a8 8 0 0 0 14.9 4" />
            <path d="M20 20v-5h-5" />
        </>
    ),
    heart: <path d="M12 20.3 4.8 13a4.7 4.7 0 0 1 6.6-6.6l.6.6.6-.6a4.7 4.7 0 0 1 6.6 6.6Z" />,
    heartFilled: (
        <path
            d="M12 20.3 4.8 13a4.7 4.7 0 0 1 6.6-6.6l.6.6.6-.6a4.7 4.7 0 0 1 6.6 6.6Z"
            fill="currentColor"
            stroke="none"
        />
    ),
    plus: (
        <>
            <path d="M12 5v14" />
            <path d="M5 12h14" />
        </>
    ),
    trash: (
        <>
            <path d="M4 7h16" />
            <path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2" />
            <path d="m6 7 1 13h10l1-13" />
            <path d="M10 11v5" />
            <path d="M14 11v5" />
        </>
    ),
    external: (
        <>
            <path d="M14 4h6v6" />
            <path d="M20 4 11 13" />
            <path d="M20 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h4" />
        </>
    ),
    check: <path d="m5 12 4.5 4.5L19 7" />,
    chevronDown: <path d="m6 9 6 6 6-6" />,
    user: (
        <>
            <circle cx="12" cy="8" r="4" />
            <path d="M4 21a8 8 0 0 1 16 0" />
        </>
    ),
    logout: (
        <>
            <path d="M10 5H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h4" />
            <path d="M15 8l4 4-4 4" />
            <path d="M19 12H9" />
        </>
    ),
    music: (
        <>
            <path d="M9 18V5l11-2v13" />
            <circle cx="6" cy="18" r="3" />
            <circle cx="17" cy="16" r="3" />
        </>
    ),
    headphones: (
        <>
            <path d="M4 13v-1a8 8 0 0 1 16 0v1" />
            <rect x="3" y="13" width="4" height="7" rx="2" />
            <rect x="17" y="13" width="4" height="7" rx="2" />
        </>
    ),
    key: (
        <>
            <circle cx="8" cy="15" r="4" />
            <path d="m11 12 8-8" />
            <path d="m16 4 4 4" />
            <path d="m14 6 3 3" />
        </>
    ),
    disc: (
        <>
            <circle cx="12" cy="12" r="9" />
            <circle cx="12" cy="12" r="2.5" />
        </>
    ),
    speed: (
        <>
            <path d="M4.2 18a8.5 8.5 0 1 1 15.6 0" />
            <path d="m12 13.5 4.2-4.2" />
            <circle cx="12" cy="14" r="1.7" fill="currentColor" stroke="none" />
        </>
    ),
    spatial: (
        <>
            <circle cx="12" cy="12" r="2.4" fill="currentColor" stroke="none" />
            <path d="M12 4.5a7.5 7.5 0 0 1 0 15" />
            <path d="M12 4.5a7.5 7.5 0 0 0 0 15" />
            <path d="M4.5 12a7.5 7.5 0 0 1 15 0" />
        </>
    ),
    playNext: (
        <>
            <path d="M4 6h9" />
            <path d="M4 12h7" />
            <path d="M4 18h5" />
            <path d="m14 12 6 4-6 4Z" fill="currentColor" stroke="none" />
        </>
    ),
};

interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'name'> {
    name: IconName;
    size?: number;
}

export function Icon({ name, size = 18, ...rest }: IconProps) {
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            {...rest}
        >
            {paths[name]}
        </svg>
    );
}
