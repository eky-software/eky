import { uiText } from '../i18n/fi.js';
import type { AppView } from '../app/appNavigation.js';
import { WorkspaceBrandButton } from '../features/workspaces/WorkspaceBrandButton.js';
import type { WorkspaceBrandState } from '../features/workspaces/useWorkspaceManagement.js';
import styles from './Sidebar.module.css';

interface SidebarNavItem {
  id: AppView;
  label: string;
}

interface SidebarNavSection {
  items: SidebarNavItem[];
  label: string;
}

const navSections: SidebarNavSection[] = [
  {
    label: uiText.layout.primaryNavigation,
    items: [
      { id: 'customers', label: uiText.modules.customers },
      { id: 'workReports', label: uiText.modules.workReports },
      { id: 'invoicing', label: uiText.modules.invoicing },
    ],
  },
  {
    label: uiText.layout.companyNavigation,
    items: [
      {
        id: 'companySettings',
        label: uiText.modules.companySettings,
      },
    ],
  },
];

interface SidebarProps {
  activeView: AppView;
  activeWorkspaceLabel?: string;
  brandState?: WorkspaceBrandState;
  isCollapsed: boolean;
  isWorkspaceManagementOpen?: boolean;
  onViewChange(view: AppView): void;
  onOpenWorkspaceManagement?: React.MouseEventHandler<HTMLButtonElement>;
  workspaceManagementAvailable?: boolean;
  workReportsAvailable?: boolean;
}

export function Sidebar({
  activeView,
  activeWorkspaceLabel = uiText.workspaces.fallbackName,
  brandState = 'browserFallback',
  isCollapsed,
  isWorkspaceManagementOpen = false,
  onViewChange,
  onOpenWorkspaceManagement = () => undefined,
  workspaceManagementAvailable = false,
  workReportsAvailable = false,
}: SidebarProps): React.JSX.Element {
  return (
    <aside
      className={`${styles.sidebar}${isCollapsed ? ` ${styles.collapsed}` : ''}`}
      aria-label={uiText.layout.modules}
      inert={isWorkspaceManagementOpen}
    >
      <WorkspaceBrandButton
        activeWorkspaceLabel={activeWorkspaceLabel}
        brandState={brandState}
        isCollapsed={isCollapsed}
        isDialogOpen={isWorkspaceManagementOpen}
        onOpenWorkspaceManagement={onOpenWorkspaceManagement}
        workspaceManagementAvailable={workspaceManagementAvailable}
      />

      <nav className={styles.navigation} aria-hidden={isCollapsed}>
        {navSections.map((section) => (
          <div className={styles.section} key={section.label}>
            <p className={styles.sectionLabel}>{section.label}</p>
            {section.items.filter(module => module.id !== 'workReports' || workReportsAvailable).map((module) => (
              <button
                aria-current={
                  isActiveNavigationItem(module.id, activeView)
                    ? 'page'
                    : undefined
                }
                className={styles.navItem}
                key={module.id}
                tabIndex={isCollapsed ? -1 : undefined}
                onClick={() => onViewChange(module.id)}
                type="button"
              >
                <span>{module.label}</span>
              </button>
            ))}
          </div>
        ))}
      </nav>
    </aside>
  );
}

function isActiveNavigationItem(
  itemId: SidebarNavItem['id'],
  activeView: AppView,
): boolean {
  if (itemId === 'companySettings') {
    return (
      activeView === 'companySettings' ||
      activeView === 'activity' ||
      activeView === 'diagnostics'
    );
  }

  return itemId === activeView;
}
