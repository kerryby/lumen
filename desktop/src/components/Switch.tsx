interface SwitchProps {
    checked: boolean;
    onChange: (checked: boolean) => void;
    label: string;
    disabled?: boolean;
}

export function Switch({ checked, onChange, label, disabled = false }: SwitchProps) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={checked}
            aria-label={label}
            className={`switch ${checked ? 'is-on' : ''}`}
            disabled={disabled}
            onClick={() => onChange(!checked)}
        >
            <span className="switch-knob" />
        </button>
    );
}
