import { TabIcon } from './TabIcon';
import { saveTabOrder, tabLabel, useTabOrder } from './tabOrder';

/** Trip settings: choose the order of the tabs in the phone's bottom bar. */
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
      <p class="hint">The first five show straight away; swipe the bar or tap its arrow for the rest. This only changes this phone, for all trips.</p>
      <ol class="taborder">
        {order.map((id, i) => (
          <li key={id}>
            <span class="row">
              <TabIcon tab={id} />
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
