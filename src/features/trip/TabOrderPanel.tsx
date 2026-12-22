import { TAB_ICON } from '../../router';
import { BAR_SIZE, saveTabOrder, tabLabel, useTabOrder } from './tabOrder';

/** Trip settings: choose which tabs sit in the phone's bottom bar, and their order. */
export function TabOrderPanel() {
  const order = useTabOrder();
  const move = (i: number, dir: -1 | 1) => {
    const next = [...order];
    [next[i], next[i + dir]] = [next[i + dir], next[i]];
    saveTabOrder(next);
  };
  return (
    <>
      <h3 class="sub">Bottom bar on this phone</h3>
      <p class="hint">The first {BAR_SIZE} show in the bar at the bottom of the screen; the rest are under More. This only changes this phone, for all trips.</p>
      <ol class="taborder">
        {order.map((id, i) => (
          <li key={id} class={i < BAR_SIZE ? 'inbar' : undefined}>
            {i === BAR_SIZE && <span class="more-line">Under More</span>}
            <span class="row">
              <span aria-hidden="true">{TAB_ICON[id]}</span>
              <span class="t">{tabLabel(id)}</span>
              <button type="button" class="iconbtn" aria-label={`Move ${tabLabel(id)} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
              <button type="button" class="iconbtn" aria-label={`Move ${tabLabel(id)} down`} disabled={i === order.length - 1} onClick={() => move(i, 1)}>↓</button>
            </span>
          </li>
        ))}
      </ol>
    </>
  );
}
