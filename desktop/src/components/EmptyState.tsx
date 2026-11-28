import { Icon, type IconName } from './Icon';

interface EmptyStateProps {
    icon?: IconName;
    title: string;
    description?: string;
    action?: { label: string; onClick: () => void };
}

export function EmptyState({ icon = 'music', title, description, action }: EmptyStateProps) {
    return (
        <div className="empty-state">
            <div className="empty-state-icon">
                <Icon name={icon} size={30} />
            </div>
            <h3>{title}</h3>
            {description ? <p>{description}</p> : null}
            {action ? (
                <button type="button" className="button button-accent" onClick={action.onClick}>
                    {action.label}
                </button>
            ) : null}
        </div>
    );
}
