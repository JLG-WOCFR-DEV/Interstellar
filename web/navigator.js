// Navigator: a pill naming the current destination, with steps to the previous
// and next ones, over a panel of picture cards, and under it the shots of that
// place. Shared by both web editions:
// `node tools/embed-navigator.js` writes it, with navigator.css and the
// pictures of assets/destinations, into index.html and web/index.html.
// `on` tells whether a shot marked `toggle`, a way of seeing, is on.
function createNavigator({ places, pictures, shots, at, on, travel, shoot }) {
  const icon = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
  const nav = document.createElement('nav');
  nav.className = 'nav';
  nav.setAttribute('aria-label', 'Destination');
  nav.innerHTML =
    `<button class="nav-step" type="button" data-step="-1">${icon('m15 18-6-6 6-6')}</button>` +
    '<button class="nav-here" type="button" aria-haspopup="true" aria-expanded="false" aria-controls="navPanel" title="Choisir une destination (N)">' +
    `<span class="nav-orb"></span><span class="nav-name"></span>${icon('m6 9 6 6 6-6')}</button>` +
    `<button class="nav-step" type="button" data-step="1">${icon('m9 18 6-6-6-6')}</button>`;
  const panel = document.createElement('div');
  panel.className = 'nav-panel';
  panel.id = 'navPanel';
  panel.hidden = true;
  panel.setAttribute('role', 'group');
  panel.setAttribute('aria-label', 'Destinations');
  const cards = places.map(place => {
    const card = document.createElement('button');
    card.className = 'nav-card';
    card.type = 'button';
    card.dataset.id = place.id;
    card.innerHTML = '<span class="nav-shot"></span><b></b><small></small>';
    card.querySelector('.nav-shot').style.backgroundImage = `url(${pictures[place.id]})`;
    card.querySelector('b').textContent = place.name;
    card.querySelector('small').textContent = place.tagline;
    panel.append(card);
    return card;
  });
  const row = document.createElement('div');
  row.className = 'nav-shots';
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', 'Vues');
  document.body.append(nav, panel, row);
  const here = nav.querySelector('.nav-here');
  const [prev, next] = nav.querySelectorAll('.nav-step');
  // The view the camera is at: the one a place opens on, then the last taken.
  let current = null, shot = 0, placed = [];
  const home = () => Math.max(0, placed.findIndex(s => s.home));
  const index = () => Math.max(0, places.findIndex(p => p.id === current));
  const neighbour = step => places[(index() + step + places.length) % places.length];

  function sync() {
    const id = at();
    if (id === current) return light();
    current = id;
    const place = places[index()];
    nav.dataset.at = row.dataset.at = place.id;
    placed = shots.filter(s => s.place === place.id);
    shot = home();
    row.replaceChildren(...placed.map((s, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.shot = s.id;
      button.textContent = s.name;
      button.title = s.hint;
      button.onclick = event => { take(i); if (event.detail > 0) button.blur(); };
      return button;
    }));
    light();
    nav.querySelector('.nav-name').textContent = place.name;
    nav.querySelector('.nav-orb').style.backgroundImage = `url(${pictures[place.id]})`;
    for (const [button, step] of [[prev, -1], [next, 1]]) {
      button.title = neighbour(step).name;
      button.setAttribute('aria-label', `Aller à : ${neighbour(step).name}`);
    }
    for (const card of cards) {
      const active = card.dataset.id === place.id;
      if (active) card.setAttribute('aria-current', 'true');
      else card.removeAttribute('aria-current');
      card.querySelector('.nav-badge')?.remove();
      if (active) {
        const badge = document.createElement('span');
        badge.className = 'nav-badge';
        badge.textContent = 'Vous êtes ici';
        card.append(badge);
      }
    }
  }
  function light() {
    for (const [i, s] of placed.entries()) if (s.toggle) row.children[i].setAttribute('aria-pressed', String(on(s.id)));
  }
  // The shot taken last is marked until the camera leaves the place.
  function take(i) {
    if (placed[i].toggle) { shoot(placed[i].id); light(); return; }
    shot = i;
    shoot(row.children[i].dataset.shot);
    for (const [j, button] of [...row.children].entries()) {
      if (j === i) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    }
    row.children[i].scrollIntoView({ block: 'nearest', inline: 'center' });
  }
  function release() {
    row.children[shot].removeAttribute('aria-current');
  }
  function open(show, focus = true) {
    if (panel.hidden === !show) return;
    panel.hidden = !show;
    row.hidden = show;
    here.setAttribute('aria-expanded', String(show));
    if (focus) (show ? cards[index()] : here).focus({ preventScroll: true });
  }
  // A mouse click must not leave the focus on a button: the page's shortcuts
  // stay out of focused widgets.
  function go(id, event) {
    const pointer = event.detail > 0;
    open(false, !pointer);
    travel(id);
    sync();
    release();
    shot = home();
    if (pointer) document.activeElement?.blur();
  }
  here.onclick = event => {
    open(panel.hidden, event.detail === 0);
    if (event.detail > 0) here.blur();
  };
  prev.onclick = event => go(neighbour(-1).id, event);
  next.onclick = event => go(neighbour(1).id, event);
  for (const card of cards) card.onclick = event => go(card.dataset.id, event);
  panel.addEventListener('keydown', event => {
    const move = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!move) return;
    event.preventDefault();
    event.stopPropagation();
    const i = cards.indexOf(document.activeElement);
    cards[(i + move + cards.length) % cards.length].focus();
  });
  addEventListener('keydown', event => {
    if (event.key !== 'Escape' || panel.hidden) return;
    event.stopImmediatePropagation();
    open(false, panel.contains(document.activeElement));
  }, true);
  addEventListener('pointerdown', event => {
    if (!panel.hidden && !panel.contains(event.target) && !nav.contains(event.target)) open(false, false);
  }, true);
  sync();
  // `release`: the user moved the camera; `next`: the following shot (the ways of
  // seeing come last, and are passed over).
  return { sync, release, toggle: () => open(panel.hidden), next: () => take((shot + 1) % placed.filter(s => !s.toggle).length) };
}

// The console of the cockpit from close by (QA1): its button for the dock, and
// the thrust in plain figures, with a shape and a word for the way it goes, for
// who cannot hear the engines or tell the colours apart. `toggle` leans there or
// back; `away` takes the focus once the button has gone.
function createConsole({ toggle, away }) {
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'consoleBtn';
  button.hidden = true;
  button.title = 'Lire la poussée sur le pupitre, puis revenir à la même vue (P ou Échap)';
  button.setAttribute('aria-controls', 'consoleRead');
  // As in the navigator, a pointer does not leave the focus behind it.
  button.onclick = event => { toggle(); if (event.detail > 0) button.blur(); };
  const read = document.createElement('div');
  read.id = 'consoleRead';
  read.hidden = true;
  read.setAttribute('role', 'meter');
  read.setAttribute('aria-label', 'Poussée des moteurs');
  read.setAttribute('aria-valuemin', '0');
  read.setAttribute('aria-valuemax', '100');
  read.innerHTML = '<span>Poussée</span><b></b><svg viewBox="0 0 16 16" aria-hidden="true"><path/></svg><em></em>';
  const [value, path, word] = ['b', 'path', 'em'].map(tag => read.querySelector(tag));
  const ways = { 1: ['En montée', 'M8 2 15 14H1Z'], 0: ['Maintien', 'M1 6H15V10H1Z'], '-1': ['Décharge', 'M8 14 1 2H15Z'] };
  let shown = '';
  // What the last image showed: whether there is a console, whether it is seen
  // from close by, the load of the engines (0 to 1) and which way it goes.
  function show({ here, open, load, way }) {
    const percent = Math.round(100*load), key = here ? `${open} ${open ? percent + ' ' + way : ''}` : '';
    if (key === shown) return;
    shown = key;
    if (!here && document.activeElement === button) away().focus({ preventScroll: true });
    button.hidden = !here;
    button.textContent = open ? 'Revenir (P)' : 'Pupitre (P)';
    button.setAttribute('aria-expanded', String(here && open));
    read.hidden = !here || !open;
    if (read.hidden) return;
    const [name, shape] = ways[way];
    value.textContent = `${percent} %`;
    word.textContent = name;
    path.setAttribute('d', shape);
    read.setAttribute('aria-valuenow', String(percent));
    read.setAttribute('aria-valuetext', `${percent} %, ${name.toLowerCase()}`);
  }
  return { button, read, show };
}
