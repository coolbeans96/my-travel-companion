import type { ComponentChildren } from 'preact';
import { TabIcon } from '../features/trip/TabIcon';

interface Props {
  tab: string;
  title: string;
  /** Links the section to its heading. */
  id?: string;
  /** One line of facts under the title. */
  fact?: ComponentChildren;
  /** Read the facts out when they change, such as after a tick. */
  live?: boolean;
  /** The main button, at the top right. */
  action?: ComponentChildren;
  /** Instead of the tab's own icon. */
  icon?: ComponentChildren;
  class?: string;
  /** Search, people and other tools, under the title. */
  children?: ComponentChildren;
}

/** The panel at the top of every section: icon, name, one line of facts, main button. */
export function PageHead({ tab, title, id, fact, live, action, icon, class: cls, children }: Props) {
  return (
    <div class={`dayhero${cls ? ` ${cls}` : ''}`}>
      <div class="hd-row">
        {icon ?? <TabIcon tab={tab} />}
        <div class="hd-name">
          <h2 class="sec" id={id}>{title}</h2>
          {fact && <p class="meta" role={live ? 'status' : undefined}>{fact}</p>}
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}

/** Whose list is showing: everyone's or one person's. */
export function WhoPicker({ people, who, onPick }: { people: { id: string; name: string }[]; who: string; onPick: (id: string) => void }) {
  if (people.length < 2) return null;
  return (
    <div class="who" role="group" aria-label="Whose list">
      {[{ id: '', name: 'Everyone' }, ...people].map((p) => (
        <button key={p.id} type="button" aria-pressed={who === p.id} onClick={() => onPick(p.id)}>{p.name}</button>
      ))}
    </div>
  );
}
