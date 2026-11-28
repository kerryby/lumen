export function EqualizerBars({ active = true }: { active?: boolean }) {
    return (
        <span className={`equalizer-bars ${active ? 'is-active' : ''}`} aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
        </span>
    );
}
