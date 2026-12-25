import type { ReactNode } from 'react';
import { useDetailsMenu } from '../hooks/useDetailsMenu';
import type { PageId } from '../lib/pages';
import { Icon } from './Icon';
import { PageLinks } from './PageLinks';

type Props = {
  current: PageId;
  label: string;
  rowLabel: string;
  buttonClass: string;
  menuClass: string;
  panelClass: string;
  rowClass: string;
  labelClass?: string;
  /** Wraps the three links in the segmented control of the surface. */
  segmented: (children: ReactNode, open: boolean) => ReactNode;
};

/** One icon in the header of every page: go to Chat, POC, or the Console. */
export function PageMenu(props: Props) {
  const { current, label, rowLabel, buttonClass, menuClass, panelClass, rowClass, labelClass } = props;
  const { open, menuProps } = useDetailsMenu();
  return (
    <details className={`${menuClass} page-menu`} {...menuProps}>
      <summary className={buttonClass} aria-label={label} title={label}>
        <Icon name="pages" size={16} />
      </summary>
      <div className={panelClass}>
        <div className={rowClass}>
          <span className={labelClass}>{rowLabel}</span>
          {props.segmented(<PageLinks current={current} />, open)}
        </div>
      </div>
    </details>
  );
}
