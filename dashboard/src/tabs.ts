import { el } from './dom.js';

export interface TabDef {
  id: string;
  label: string;
}

export interface TabsHandle {
  list: HTMLElement;
  select(id: string, focus?: boolean): void;
}

/** WAI-ARIA tablist with roving tabindex and Left, Right, Home, End. Panels are managed by the caller via onSelect. */
export function renderTabs(defs: TabDef[], active: string, onSelect: (id: string) => void): TabsHandle {
  const list = el('div', { class: 'tabs', attrs: { role: 'tablist', 'aria-label': 'Views' } });
  const tabs = defs.map((d) => el('button', { id: `tab-${d.id}`, text: d.label, attrs: { type: 'button', role: 'tab', 'aria-controls': `panel-${d.id}`, 'data-tab': d.id } }));
  const select = (id: string, focus = false): void => {
    tabs.forEach((t, i) => {
      const on = defs[i]?.id === id;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      if (on && focus) t.focus();
    });
    onSelect(id);
  };
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => select(defs[i]?.id ?? active));
    t.addEventListener('keydown', (e) => {
      let next = -1;
      if (e.key === 'ArrowRight') next = (i + 1) % tabs.length;
      else if (e.key === 'ArrowLeft') next = (i - 1 + tabs.length) % tabs.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = tabs.length - 1;
      if (next < 0) return;
      e.preventDefault();
      select(defs[next]?.id ?? active, true);
    });
  });
  list.append(...tabs);
  tabs.forEach((t, i) => {
    const on = defs[i]?.id === active;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
  });
  return { list, select };
}
