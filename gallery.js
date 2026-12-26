// Shows the saved pieces as a grid, carousel or catalogue.

const gridView = document.getElementById('grid-view');
const carouselView = document.getElementById('carousel-view');
const catalogueView = document.getElementById('catalogue-view');
const VIEWS = { grid: gridView, carousel: carouselView, catalogue: catalogueView };
let activeView = 'grid';
const pieceGrid = document.getElementById('piece-grid');
const sortSelect = document.getElementById('sort-order');
const archiveMessage = document.getElementById('archive-message');
const viewButtons = document.querySelectorAll('.view-toggle button');

let allPieces = [];     // every saved piece, sorted in the current order
let pieces = [];        // the pieces being shown: all of them, or one person's
let personFilter = new URLSearchParams(location.search).get('person') || ''; // name shown, or '' for all
let imageUrls = new Map(); // piece id -> URL for its stored image
let personColors = new Map(); // lowercase name -> the color chosen for that person
let giftIdeaIds = new Set();  // ids of pieces marked "Gift Idea?", outlined in every view
let carouselIndex = 0;  // which piece the carousel is showing

function compareText(a, b) {
  return a.localeCompare(b, undefined, { sensitivity: 'base' });
}

// The day a piece was collected, as YYYY-MM-DD. Pieces saved before the
// collected date was asked for use the day they were added instead.
function collectedDate(piece) {
  if (piece.dateCollected) return piece.dateCollected;
  const added = new Date(piece.dateAdded);
  const month = String(added.getMonth() + 1).padStart(2, '0');
  const day = String(added.getDate()).padStart(2, '0');
  return `${added.getFullYear()}-${month}-${day}`;
}

// YYYY-MM-DD and ISO date strings both order by date when compared as text.
// Pieces collected on the same day are ordered by when they were added, and
// the id breaks ties between pieces saved in the same millisecond.
function newestFirst(a, b) {
  return collectedDate(b).localeCompare(collectedDate(a))
    || b.dateAdded.localeCompare(a.dateAdded)
    || b.id - a.id;
}

const SORT_ORDERS = {
  newest: newestFirst,
  oldest: (a, b) => newestFirst(b, a),
  title: (a, b) => compareText(a.title, b.title) || newestFirst(a, b),
  person: (a, b) => compareText(peopleSortKey(a), peopleSortKey(b)) || newestFirst(a, b),
};

// Pieces tagged with several people sort by their names in A-Z order.
function peopleSortKey(piece) {
  return [...getPiecePeople(piece)].sort(compareText).join(', ');
}

// Shows a YYYY-MM-DD date like "May 3, 2024". The parts are read directly,
// because new Date("2024-05-03") means midnight UTC, which is the day
// before in time zones west of UTC.
function formatDate(dateString) {
  const [year, month, day] = dateString.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

// Shows a YYYY-MM-DD date as MM/DD/YY, like "05/03/24", for the grid. The
// carousel, with the full descriptions, writes the date out in full.
function formatShortDate(dateString) {
  const [year, month, day] = dateString.split('-');
  return `${month}/${day}/${year.slice(-2)}`;
}

// Names that differ only in capitals belong to the same person.
function personKey(name) {
  return name.toLowerCase();
}

function isTaggedWith(piece, name) {
  const key = personKey(name);
  return getPiecePeople(piece).some((person) => personKey(person) === key);
}

// Sorts every piece, then picks out the ones being shown.
function sortAndFilterPieces() {
  allPieces.sort(SORT_ORDERS[sortSelect.value]);
  pieces = personFilter ? allPieces.filter((piece) => isTaggedWith(piece, personFilter)) : allPieces.slice();
}

function renderGrid() {
  pieceGrid.replaceChildren();

  pieces.forEach((piece, index) => {
    const item = document.createElement('li');

    // Selecting a piece opens it in Looking Back.
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'piece-tile';
    tile.addEventListener('click', () => {
      carouselIndex = index;
      showView('carousel');
    });

    const frame = document.createElement('span');
    frame.className = 'piece-frame';
    frame.classList.toggle('is-gift', giftIdeaIds.has(piece.id));
    const image = document.createElement('img');
    fitToPhoto(image);
    image.alt = piece.title;
    frame.append(image, createBookmark());
    showPhoto(image, piece.id); // once in its box, which takes the photo's shape

    // Below the picture: a dot for each person, centered, then the date. The
    // title and names aren't shown, so they're given to screen readers.
    const people = getPiecePeople(piece);
    const dots = peopleDots(people, personColors);
    dots.classList.add('piece-dots');

    const details = document.createElement('span');
    details.className = 'piece-details';
    const date = document.createElement('span');
    date.className = 'piece-date';
    date.textContent = formatShortDate(collectedDate(piece));
    details.append(date);

    tile.setAttribute('aria-label', `${piece.title}, ${formatNames(people)}, collected ${formatDate(collectedDate(piece))}${giftIdeaIds.has(piece.id) ? ', gift idea' : ''}`);
    tile.append(frame, dots, details);
    item.append(tile);
    pieceGrid.append(item);
  });
}

// Looking Back: each piece as its card (the same card as a piece's own
// view: photo, people's circles, date, title, speech bubbles, "Edit piece"),
// in a row that moves with the scrolling as it happens. carouselPosition is
// where the row is, counted in pieces (a fraction while it moves). The card
// nearest the middle is the main one, at full size in the middle of the
// window; the cards before and after show beside it, smaller and faded, and
// fade out further along. When the scrolling stops, the row glides onto the
// nearest card. The row wraps around, so every whole number is a place in it,
// showing piece (place mod the number of pieces).
const carouselStage = document.querySelector('.carousel');
const carouselTrack = document.querySelector('.carousel-track');
let carouselPosition = 0;         // where the row is shown now
let carouselTarget = 0;           // where it is heading
const carouselSlides = new Map(); // place in the row -> the box showing it

// Starts the row afresh on carouselIndex (opening the view, or after the
// pieces change).
function renderCarousel() {
  stopCarouselGlide();
  carouselSlides.forEach((slide) => slide.remove());
  carouselSlides.clear();
  if (!pieces[carouselIndex]) return;
  carouselPosition = carouselTarget = carouselIndex;
  renderStack();
  renderCarouselText();
  if (carouselView.hidden) return; // drawn when the view opens (cards are measured)
  sizeCarouselStage();
  layoutCarousel();
}

// Marks the circle of the piece in the middle as the current one.
function renderCarouselText() {
  stackBooks.querySelectorAll('.stack-book').forEach((book, index) => {
    if (index === carouselIndex) book.setAttribute('aria-current', 'true');
    else book.removeAttribute('aria-current');
  });
}

// The stack below the cards: every piece as a circle (the size of the cards'
// circles), side by side in the carousel's order, colored by the person it's
// tagged with (a blend from top to bottom when there are several). The stack
// slides with the scrolling so the circle of the piece being looked at stays
// in the middle, twice the size of the rest. Clicking a circle moves to its
// piece.
const stackBooks = document.getElementById('stack-books');

function renderStack() {
  stackBooks.replaceChildren(...pieces.map((piece, index) => {
    const book = document.createElement('button');
    book.type = 'button';
    book.className = 'stack-book';
    book.style.background = bookColor(getPiecePeople(piece));
    book.setAttribute('aria-label', `${piece.title}, for ${formatNames(getPiecePeople(piece))}, collected ${formatDate(collectedDate(piece))}`);
    book.addEventListener('click', () => goToPiece(index));
    return book;
  }));
}

// A person's color, or the text color for anyone without one; several people
// blend from top to bottom.
function bookColor(people) {
  const colors = people.map((name) => personColors.get(personKey(name)) || 'currentColor');
  if (colors.length === 0) return 'currentColor';
  return colors.length === 1 ? colors[0] : `linear-gradient(${colors.join(', ')})`;
}

// Each circle grows (up to twice its size) by how close its piece is to the
// middle of the row.
function liftStack() {
  const count = pieces.length;
  stackBooks.querySelectorAll('.stack-book').forEach((book, index) => {
    let distance = (((index - carouselPosition) % count) + count) % count; // the row wraps around
    if (distance > count / 2) distance = count - distance;
    book.style.setProperty('--lift', Math.max(0, 1 - distance).toFixed(3));
  });
}

// The stack slides along with the row of pieces, so the book of the piece in
// the middle is always in the middle of the stack, under its title and above
// its date. Between two pieces it sits between their books; past the last
// piece it slides back to the first, as the row wraps around.
function scrollStack() {
  const books = stackBooks.children;
  if (!books.length) return;
  const count = pieces.length;
  const before = Math.floor(carouselPosition);
  const moved = carouselPosition - before;
  const centreOf = (place) => {
    const book = books[wrapIndex(place)];
    return book.offsetLeft + book.offsetWidth / 2;
  };
  const centre = count > 1 ? centreOf(before) + (centreOf(before + 1) - centreOf(before)) * moved : centreOf(before);
  stackBooks.style.transform = `translateX(${stackBooks.parentElement.clientWidth / 2 - centre}px)`;
}

// Moves the row to a piece, gliding past the ones between.
function goToPiece(index) {
  if (editing || !pieces[index]) return;
  carouselTarget = Math.round(carouselPosition) + (index - carouselIndex);
  glideCarousel();
}

// The row's sizes. Where a card has its photo beside its bubbles (wider
// screens), the row has a fixed height, set from the window's, and each card
// is drawn at up to 1.25 times its original size, shrunk (everything on it
// together, through --scale) to fit that height. Both are then grown by
// CARD_GROWTH, so the cards are that much bigger (the circles below aren't).
// Where cards stack in one column (narrow screens and phones), they keep
// their original size and the row is as tall as the main card. The cards beside the main one are drawn at
// PEEK_SCALE of their size, tucked OVERLAP pixels behind it.
const CARD_GROWTH = 1.15;
const CARD_SCALE = 1.25 * CARD_GROWTH;
const PEEK_SCALE = 0.55;
const sideBySideCards = window.matchMedia('(min-width: 761px)');
const overlap = () => (sideBySideCards.matches ? 48 : 16);

function stageHeight() {
  return Math.min(680, Math.max(360, window.innerHeight - 300)) * CARD_GROWTH;
}

function sizeCarouselStage() {
  carouselStage.style.height = sideBySideCards.matches ? `${stageHeight()}px` : '';
}

// Fits a card to the row's height (wider screens) by its --scale.
function fitCarouselCard(slide) {
  const card = slide.querySelector('.piece-card');
  if (!sideBySideCards.matches) {
    slide.style.setProperty('--scale', 1);
    return;
  }
  const room = stageHeight();
  let scale = CARD_SCALE;
  slide.style.setProperty('--scale', scale);
  let height = card.offsetHeight;
  for (let step = 0; step < 4 && height > room + 0.5; step += 1) {
    scale *= room / height;
    slide.style.setProperty('--scale', scale);
    height = card.offsetHeight;
  }
}

// Draws the row at carouselPosition: adds the cards coming into view, removes
// the ones gone past, and sizes, places and fades each by its distance from
// the middle.
function layoutCarousel() {
  if (carouselView.hidden || !pieces.length) return;
  const nearest = Math.round(carouselPosition);
  if (wrapIndex(nearest) !== carouselIndex) {
    carouselIndex = wrapIndex(nearest);
    renderCarouselText();
  }

  // Within two places of the middle (only the one piece, if there is just one).
  const reach = pieces.length > 1 ? 2 : 0.5;
  const places = [];
  for (let place = Math.ceil(carouselPosition - reach); place < carouselPosition + reach; place += 1) {
    places.push(place);
  }
  carouselSlides.forEach((slide, place) => {
    if (!places.includes(place)) {
      slide.remove();
      carouselSlides.delete(place);
    }
  });

  // Each card's size and fade by its distance from the middle.
  const looks = new Map(places.map((place) => {
    const slide = carouselSlides.get(place) || addCarouselSlide(place);
    const distance = Math.abs(place - carouselPosition);
    const past = Math.max(0, distance - 1);
    const scale = distance <= 1
      ? 1 + (PEEK_SCALE - 1) * distance  // from the middle out to a sneak peek
      : PEEK_SCALE * (1 - 0.3 * past);   // from a sneak peek to gone
    const opacity = distance <= 1 ? 1 - 0.5 * distance : 0.5 * (1 - past);
    const halfWidth = (slide.firstElementChild.offsetWidth * scale) / 2;
    return [place, { slide, scale, opacity, halfWidth }];
  }));

  // Side by side, each card tucked a little behind its neighbour. The two
  // cards either side of the position are placed first, the middle point
  // falling between them by how far the row has moved; the rest follow
  // outwards from them.
  const gap = (left, right) => looks.get(left).halfWidth + looks.get(right).halfWidth - overlap();
  const before = Math.floor(carouselPosition);
  const x = new Map();
  if (looks.has(before + 1)) {
    const moved = carouselPosition - before;
    x.set(before, -moved * gap(before, before + 1));
    x.set(before + 1, (1 - moved) * gap(before, before + 1));
  } else {
    x.set(before, 0); // only one piece
  }
  places.filter((place) => place > before + 1).forEach((place) => x.set(place, x.get(place - 1) + gap(place - 1, place)));
  places.filter((place) => place < before).reverse().forEach((place) => x.set(place, x.get(place + 1) - gap(place, place + 1)));

  looks.forEach(({ slide, scale, opacity }, place) => {
    const distance = Math.abs(place - carouselPosition);
    slide.style.transform = `translate(-50%, -50%) translateX(${x.get(place)}px) scale(${scale})`;
    slide.style.opacity = opacity;
    slide.style.zIndex = Math.round(100 - distance * 10);

    // Only the main card can be used (and is read by screen readers); a card
    // beside it is one target that moves to it when clicked (its contents
    // are inert, so the click lands on the slide itself).
    const isMain = place === nearest;
    slide.classList.toggle('is-main', isMain);
    slide.firstElementChild.inert = !isMain;
    slide.setAttribute('aria-hidden', String(!isMain));
  });

  // The row is tall enough for every card in it at its current size (the
  // main one and those beside it), so none is cut off or runs into the
  // circles below: on wider screens at least its fixed height, on narrow
  // ones as tall as the tallest card.
  const tallest = Math.max(...[...looks.values()].map(({ slide, scale }) => slide.firstElementChild.offsetHeight * scale));
  const rowHeight = sideBySideCards.matches ? Math.max(stageHeight(), tallest) : tallest;
  carouselStage.style.height = `${Math.ceil(rowHeight)}px`;
  const main = carouselSlides.get(nearest);
  // The stack's circles are the size of the main card's (before its growth).
  if (main) {
    const growth = sideBySideCards.matches ? CARD_GROWTH : 1;
    stackBooks.style.setProperty('--scale', (Number(main.style.getPropertyValue('--scale')) || 1) / growth);
  }

  liftStack();
  scrollStack();
}

function addCarouselSlide(place) {
  const piece = pieces[wrapIndex(place)];
  const slide = document.createElement('div');
  slide.className = 'carousel-slide';
  slide.dataset.place = place;
  carouselTrack.append(slide);
  slide.append(buildPieceCard(piece));
  fitCarouselCard(slide);
  // Once the photo's shape is known, the card is fitted again and the cards
  // beside it are spaced to it.
  slide.querySelector('.piece-card-photo img').addEventListener('load', () => {
    if (!slide.isConnected) return;
    fitCarouselCard(slide);
    layoutCarousel();
  });
  carouselSlides.set(place, slide);
  return slide;
}

// Turns any step past either end into a position that wraps around.
function wrapIndex(index) {
  return (index + pieces.length) % pieces.length;
}

// Move one piece (or more) along, wrapping around at either end.
function moveCarousel(step) {
  if (pieces.length < 2 || editing) return;
  carouselTarget = Math.round(carouselTarget) + step;
  glideCarousel();
}

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

// The row follows carouselTarget closely, easing the last bit of the way so
// scrolling (and the glide onto a piece afterwards) looks smooth. With reduced
// motion it jumps straight there.
const GLIDE_TIME = 90; // ms; smaller follows more tightly
let glideFrame = null;
let glideTime = 0;

function glideCarousel() {
  if (glideFrame !== null) return;
  glideTime = performance.now();
  glideFrame = requestAnimationFrame(glideStep);
}

function glideStep(now) {
  const elapsed = Math.min(64, now - glideTime);
  glideTime = now;
  const gap = carouselTarget - carouselPosition;
  if (reduceMotion.matches || Math.abs(gap) < 0.002) {
    carouselPosition = carouselTarget;
  } else {
    carouselPosition += gap * (1 - Math.exp(-elapsed / GLIDE_TIME));
  }
  layoutCarousel();
  glideFrame = carouselPosition === carouselTarget ? null : requestAnimationFrame(glideStep);
}

function stopCarouselGlide() {
  cancelAnimationFrame(glideFrame);
  glideFrame = null;
}

// Each piece's box takes the shape of its photo (wide, tall or square), so its
// edges hug the picture with no empty space around it. The shape is kept as
// --ratio (width / height) on the box, and remembered for each piece so a
// carousel box can change shape right away when it moves to a photo seen before.
const photoRatios = new Map();

function fitToPhoto(image) {
  image.addEventListener('load', () => {
    const ratio = image.naturalWidth / image.naturalHeight;
    photoRatios.set(image.dataset.pieceId, ratio);
    setPhotoRatio(image, ratio);
  });
}

function setPhotoRatio(image, ratio) {
  if (image.parentElement) image.parentElement.style.setProperty('--ratio', ratio);
}

// Shows a piece's photo in an image, taking its shape at once if it's known.
function showPhoto(image, id) {
  image.dataset.pieceId = id;
  if (photoRatios.has(String(id))) setPhotoRatio(image, photoRatios.get(String(id)));
  image.src = photoUrl(id);
}

// A bookmark, filled white, marking a gift idea. Every square has one; it
// shows only on gift ideas (.is-gift).
function createBookmark() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'bookmark');
  svg.setAttribute('viewBox', '0 0 10 14');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Gift idea');
  const shape = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  shape.setAttribute('d', 'M0 0H10V14L5 10.5L0 14Z');
  svg.append(shape);
  return svg;
}

// The view is kept in the address (#carousel or #catalogue), so a
// refresh stays on it.
function showView(view) {
  if (editing) stopEditing();
  activeView = view;
  const hash = view === 'grid' ? '' : `#${view}`;
  history.replaceState(null, '', location.pathname + location.search + hash);

  updateViewButtons();

  // The catalogue orders books by name; the other views order pieces.
  document.getElementById('sort-order-control').hidden = view === 'catalogue';
  document.getElementById('catalogue-order-control').hidden = view !== 'catalogue';
  // The catalogue shows no photos, so it has no photo filter.
  document.getElementById('photo-filter-control').hidden = view === 'catalogue';
  keepDropdownWidths(); // a dropdown just shown can only be measured now

  if (allPieces.length === 0) return;
  Object.entries(VIEWS).forEach(([name, section]) => {
    section.hidden = name !== view;
  });
  if (view === 'carousel') renderCarousel();
  if (view === 'catalogue') placeShelf(); // the shelf can only be measured once it shows
  updatePersonHeading();
}

function currentView() {
  const view = location.hash.slice(1);
  return view in VIEWS ? view : 'grid';
}

function showMessage(html) {
  archiveMessage.innerHTML = html;
  archiveMessage.hidden = false;
  Object.values(VIEWS).forEach((section) => {
    section.hidden = true;
  });
}

// "Pieces of Us" shows everyone's pieces, so it also leaves a person's pieces.
viewButtons.forEach((button) => {
  button.addEventListener('click', () => {
    if (button.dataset.view === 'grid' && personFilter) choosePerson('');
    showView(button.dataset.view);
  });
});

// The view buttons' moving icons ("Looking Back" and "Albums"): pointing at
// the button (or its view being shown) plays the icon open; moving away
// (while another view is shown) plays it backwards from wherever it is. The
// button gets .is-open while open (Looking Back's widens to fit, see
// style.css). makeAnimations(options) starts each part's animation.
function playIconOnHover(button, duration, makeAnimations) {
  if (!button || !button.animate) return;
  const animations = makeAnimations({ duration, fill: 'both' });
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let open = null;

  function update(instant) {
    const shouldOpen = button.matches(':hover, :focus-visible') || button.getAttribute('aria-pressed') === 'true';
    if (shouldOpen === open) return;
    const first = open === null;
    open = shouldOpen;
    button.classList.toggle('is-open', open);
    animations.forEach((animation) => {
      if (instant || first || reduceMotion.matches) {
        animation.pause();
        animation.currentTime = open ? duration : 0;
      } else {
        animation.playbackRate = open ? 1 : -1;
        animation.play();
      }
    });
  }

  update(true);
  ['pointerenter', 'pointerleave', 'focus', 'blur'].forEach((type) => {
    button.addEventListener(type, () => update(false));
  });
  new MutationObserver(() => update(false)).observe(button, { attributes: true, attributeFilter: ['aria-pressed'] });
}

// "Looking Back": the lead circle winds back a little, then shoots right
// past its spot and settles, as two more slide out from behind it to the
// left, appearing only once they start to move.
(function animateLookingBackIcon() {
  const button = document.querySelector('.looking-back-button');
  if (!button) return;
  const at = (x) => `translateX(${x}px)`;
  // When the two others start moving (19.01% of the original 27.51%)
  const start = 0.691;
  const appear = [
    { opacity: 0 },
    { opacity: 0, offset: start },
    { opacity: 1, offset: start + 0.04 },
    { opacity: 1 },
  ];
  playIconOnHover(button, 550, (options) => {
    const lead = button.querySelector('.back-circle-lead');
    const middle = button.querySelector('.back-circle-middle');
    const left = button.querySelector('.back-circle-left');
    return [
      lead.animate([
        { transform: at(111.5), easing: 'cubic-bezier(0.624, 0.001, 0, 1.244)' },
        { transform: at(99.5), offset: 0.268, easing: 'cubic-bezier(0.509, 0.003, 0.386, 1.049)' },
        { transform: at(244), offset: 0.913, easing: 'cubic-bezier(0.7, -0.4, 0.4, 1.4)' },
        { transform: at(223) },
      ], options),
      middle.animate([
        { transform: at(223) },
        { transform: at(223), offset: start, easing: 'ease-in-out' },
        { transform: at(111.5) },
      ], options),
      left.animate([
        { transform: at(223) },
        { transform: at(223), offset: start, easing: 'ease-out' },
        { transform: at(0) },
      ], options),
      middle.animate(appear, options),
      left.animate(appear, options),
    ];
  });
})();

// "Albums": one book spine in the middle hops up and lands; a spine fades in
// on its right and hops, then one on its left, like a little wave along the
// shelf. (Offsets are the original 2s loop's times out of the 0.8s it moves.)
(function animateAlbumsIcon() {
  const button = document.querySelector('.albums-button');
  if (!button) return;
  const hop = 'cubic-bezier(0.45, 1.45, 0.8, 1)';
  const up = (y) => `translateY(${y}px)`;
  const fade = 'cubic-bezier(0.5, 0, 0.5, 1)';
  playIconOnHover(button, 800, (options) => {
    const middle = button.querySelector('.album-spine-middle');
    const right = button.querySelector('.album-spine-right');
    const left = button.querySelector('.album-spine-left');
    return [
      middle.animate([
        { transform: up(0), easing: hop },
        { transform: up(-25), offset: 0.309, easing: hop },
        { transform: up(0), offset: 0.646 },
        { transform: up(0) },
      ], options),
      right.animate([
        { transform: up(0) },
        { transform: up(0), offset: 0.181, easing: hop },
        { transform: up(-27), offset: 0.519, easing: hop },
        { transform: up(0), offset: 0.818 },
        { transform: up(0) },
      ], options),
      right.animate([
        { opacity: 0, easing: fade },
        { opacity: 1, offset: 0.435 },
        { opacity: 1 },
      ], options),
      left.animate([
        { transform: up(0) },
        { transform: up(0), offset: 0.342, easing: hop },
        { transform: up(-27), offset: 0.646, easing: hop },
        { transform: up(0) },
      ], options),
      left.animate([
        { opacity: 0 },
        { opacity: 0, offset: 0.145, easing: fade },
        { opacity: 1, offset: 0.519 },
        { opacity: 1 },
      ], options),
    ];
  });
})();

// Where the dropdowns' lists are styled (see style.css), a dropdown is only
// as wide as the choice showing, so it would change width with each pick.
// Each is kept as wide as its longest choice instead, as a plain one is.
function keepDropdownWidths() {
  if (!CSS.supports('appearance', 'base-select')) return;
  document.querySelectorAll('.archive-controls select').forEach((select) => {
    if (!select.offsetParent) return; // hidden: measured once it shows
    const chosen = select.value;
    select.style.minWidth = '';
    let widest = 0;
    [...select.options].forEach((option) => {
      select.value = option.value;
      widest = Math.max(widest, select.getBoundingClientRect().width);
    });
    select.value = chosen;
    if (widest) select.style.minWidth = `${Math.ceil(widest)}px`;
  });
}
keepDropdownWidths();
document.fonts?.ready.then(keepDropdownWidths);

sortSelect.addEventListener('change', () => {
  if (editing) stopEditing();
  sortAndFilterPieces();
  carouselIndex = 0;
  renderGrid();
  renderCarousel();
});

// Clicking a piece beside the main one moves to it.
carouselTrack.addEventListener('click', (event) => {
  const slide = event.target.closest('.carousel-slide');
  if (!slide || editing || slide.classList.contains('is-main')) return;
  carouselTarget = Number(slide.dataset.place);
  glideCarousel();
});

// The row is drawn in pixels, so it's drawn again when the window changes
// size, and when the fonts arrive (they change how much room the words take).
function refitCarousel() {
  if (carouselView.hidden || !pieces.length) return;
  sizeCarouselStage();
  carouselSlides.forEach(fitCarouselCard);
  layoutCarousel();
}
window.addEventListener('resize', refitCarousel);
document.fonts.addEventListener('loadingdone', refitCarousel);

// Left and right arrow keys move the carousel; so do up and down while the
// pieces themselves are focused.
document.addEventListener('keydown', (event) => {
  if (carouselView.hidden || editing || event.target.closest('select, input, textarea')) return;
  if (event.key === 'ArrowLeft') moveCarousel(-1);
  if (event.key === 'ArrowRight') moveCarousel(1);
  if (event.target === carouselStage && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
    event.preventDefault();
    moveCarousel(event.key === 'ArrowDown' ? 1 : -1);
  }
});

// Scrolling through Looking Back: over the pieces, the row moves with the
// scrolling as it happens (mouse wheel or trackpad; on a touch screen, the
// finger sliding up or down). Scrolling down, or sliding up, brings the next
// pieces. When it stops, the row settles on the nearest piece, leaning the way
// it was going, so even one notch of a mouse wheel moves on one piece.
// Elsewhere the page scrolls as usual.
const SCROLL_PER_PIECE = 200; // pixels of scrolling that move one piece
const SWIPE_PER_PIECE = 160;  // pixels a finger slides to move one piece
const SETTLE_AFTER = 160;     // ms of no scrolling before settling on a piece
const SETTLE_LEAN = 0.3;      // how far (in pieces) settling leans the way it was going
let scrollDirection = 0;      // 1 toward the next pieces, -1 back
let settleTimer = null;

function settleCarousel() {
  carouselTarget = Math.round(carouselTarget + SETTLE_LEAN * scrollDirection);
  glideCarousel();
}

carouselStage.addEventListener('wheel', (event) => {
  if (carouselView.hidden || editing || event.ctrlKey || pieces.length < 2) return;
  if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return; // sideways scrolling isn't ours
  event.preventDefault(); // the page stays put while scrolling over the pieces

  const scrolled = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY; // lines to pixels
  carouselTarget += scrolled / SCROLL_PER_PIECE;
  scrollDirection = Math.sign(scrolled);
  glideCarousel();
  clearTimeout(settleTimer);
  settleTimer = setTimeout(settleCarousel, SETTLE_AFTER);
}, { passive: false });

let swipe = null;    // a finger on the pieces: where it began, and the row then
let swiped = false;  // the last touch slid the row (so it isn't also a click)
carouselStage.addEventListener('pointerdown', (event) => {
  swiped = false; // every press starts afresh, a mouse's included
  if (event.pointerType === 'mouse' || editing || pieces.length < 2) return;
  clearTimeout(settleTimer);
  swipe = { x: event.clientX, y: event.clientY, lastY: event.clientY, from: carouselTarget, sliding: false };
});
carouselStage.addEventListener('pointermove', (event) => {
  if (!swipe) return;
  const dx = event.clientX - swipe.x;
  const dy = event.clientY - swipe.y;
  if (!swipe.sliding) {
    if (Math.hypot(dx, dy) < 8) return;            // still a tap
    if (Math.abs(dx) > Math.abs(dy)) {              // sideways: not ours
      swipe = null;
      return;
    }
    swipe.sliding = true;
    carouselStage.setPointerCapture(event.pointerId);
  }
  if (event.clientY !== swipe.lastY) scrollDirection = event.clientY < swipe.lastY ? 1 : -1;
  swipe.lastY = event.clientY;
  carouselTarget = swipe.from - dy / SWIPE_PER_PIECE; // sliding up brings the next piece
  glideCarousel();
});
const endSwipe = () => {
  if (swipe && swipe.sliding) {
    swiped = true;
    settleCarousel();
  }
  swipe = null;
};
carouselStage.addEventListener('pointerup', endSwipe);
carouselStage.addEventListener('pointercancel', endSwipe);
// A swipe that ends on a sneak peek doesn't also count as clicking it.
carouselStage.addEventListener('click', (event) => {
  if (!swiped) return;
  swiped = false;
  event.stopPropagation();
}, true);

async function loadArchive() {
  try {
    allPieces = await getAllPieces();
  } catch (error) {
    showMessage('The archive could not be loaded in this browser.');
    return;
  }

  // Without saved colors, names just use the text color.
  try {
    personColors = await getPersonColors();
  } catch (error) {
    personColors = new Map();
  }

  // Without the gift ideas, no piece is outlined.
  try {
    giftIdeaIds = await getGiftIdeaIds();
  } catch (error) {
    giftIdeaIds = new Set();
  }

  if (allPieces.length === 0) {
    showMessage('No pieces yet. <a href="submit.html">Add your first one.</a>');
    return;
  }

  imageUrls = new Map(allPieces.map((piece) => [piece.id, URL.createObjectURL(piece.image)]));

  // A name in the address that no longer has pieces shows everything instead.
  if (!allPieces.some((piece) => isTaggedWith(piece, personFilter))) {
    personFilter = '';
  }

  sortAndFilterPieces();
  renderGrid();
  renderCatalogue();
  updatePersonHeading();
  showView(currentView());
  setPhotoFilter(savedPhotoFilter());
}

// ---------------------------------------------------------------------------
// People: choosing a person (their album, or a color circle on a piece's
// card) shows only their pieces in the grid and carousel, and the grid's
// heading becomes "Pieces of [name]". The "Pieces of Us" button shows
// everyone's pieces again.

const gridTitle = document.getElementById('grid-title');
const personLabel = document.getElementById('person-label');

// Each person once, using the spelling of their first piece, with a count.
// A piece tagged with several people counts once for each of them.
function getPeople() {
  const people = new Map();
  [...allPieces]
    .sort((a, b) => a.dateAdded.localeCompare(b.dateAdded))
    .forEach((piece) => {
      getPiecePeople(piece).forEach((name) => {
        const key = personKey(name);
        if (people.has(key)) {
          people.get(key).count += 1;
        } else {
          people.set(key, { name, count: 1 });
        }
      });
    });
  return [...people.values()].sort((a, b) => compareText(a.name, b.name));
}

// A person's name in black, followed by a dot in their color.
function nameWithDot(name) {
  const wrapper = document.createElement('span');
  wrapper.className = 'name-with-dot';
  const label = document.createElement('span');
  label.className = 'person-name';
  label.textContent = name;
  wrapper.append(label, peopleDots([name], personColors));
  return wrapper;
}


// On one person's pieces, the small label above the grid shows their name
// and a dot in their color; on everyone's, it's hidden. (If the page has the
// "Pieces of Us" heading, it reads "Pieces of [name]" instead.)
function updatePersonHeading() {
  const person = personFilter && getPeople().find((entry) => personKey(entry.name) === personKey(personFilter));
  if (personLabel) {
    personLabel.hidden = !person;
    personLabel.replaceChildren(...(person ? [nameWithDot(person.name)] : []));
  }
  if (gridTitle) {
    if (person) gridTitle.replaceChildren('Pieces of ', nameWithDot(person.name));
    else gridTitle.textContent = 'Pieces of Us';
  }
}

// The button of the view being shown looks pressed in. On one person's
// pieces, "Pieces of Us" doesn't, since it leads back to everyone's.
function updateViewButtons() {
  viewButtons.forEach((button) => {
    const showing = button.dataset.view === activeView && !(button.dataset.view === 'grid' && personFilter);
    button.setAttribute('aria-pressed', String(showing));
  });
}

// The chosen person is kept in the address (?person=...), so a refresh keeps it.
function choosePerson(name) {
  if (editing) stopEditing();
  personFilter = name;
  const search = name ? `?person=${encodeURIComponent(name)}` : '';
  history.replaceState(null, '', location.pathname + search + location.hash);

  sortAndFilterPieces();
  carouselIndex = 0;
  renderGrid();
  renderCarousel();
  updatePersonHeading();
  updateViewButtons();
}

// ---------------------------------------------------------------------------
// A piece's card, as shown in Looking Back: the photo, with a circle in each
// person's color below it (choosing one shows that person's album), the date
// it was collected and its title, with "Edit piece" at the right of the
// title's line; beside the photo, what the piece means to each person, in a
// speech bubble in their color.

function buildPieceCard(piece) {
  const people = getPiecePeople(piece);
  const card = document.createElement('article');
  card.className = 'piece-card';

  const photo = document.createElement('div');
  photo.className = 'piece-frame piece-card-photo';
  photo.classList.toggle('is-gift', giftIdeaIds.has(piece.id));
  const image = document.createElement('img');
  image.alt = piece.title;
  image.draggable = false;
  fitToPhoto(image);
  photo.append(image, createBookmark());

  // One bubble per person. An older piece has one description for everyone,
  // shown under all their names in the first person's color.
  const words = document.createElement('div');
  words.className = 'piece-card-words';
  words.append(...getPieceDescriptions(piece)
    .filter(({ text }) => text)
    .map(({ person, text }) => {
      const speech = document.createElement('div');
      speech.className = 'speech';
      const name = document.createElement('p');
      name.className = 'speech-name';
      name.textContent = person || formatNames(people);
      const bubble = document.createElement('p');
      bubble.className = 'speech-bubble';
      bubble.textContent = text;
      const color = personColor(person || people[0] || '');
      bubble.style.setProperty('--bubble', color);
      bubble.style.setProperty('--bubble-text', readableTextOn(color));
      speech.append(name, bubble);
      return speech;
    }));

  const circles = document.createElement('div');
  circles.className = 'piece-card-people';
  circles.append(...people.map((name) => {
    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = 'piece-card-dot';
    dot.title = name;
    dot.setAttribute('aria-label', `See ${name}'s album`);
    dot.style.setProperty('--dot', personColor(name));
    dot.addEventListener('click', () => {
      choosePerson(name);
      showView('grid');
    });
    return dot;
  }));
  const date = document.createElement('p');
  date.className = 'piece-card-date';
  date.textContent = `collected ${formatDate(collectedDate(piece))}`;
  const title = document.createElement('h2');
  title.className = 'piece-card-title';
  title.textContent = piece.title;
  const details = document.createElement('div');
  details.className = 'piece-card-details';
  details.append(circles, date, title);

  // Opens the edit form below the row.
  const edit = document.createElement('button');
  edit.type = 'button';
  edit.className = 'piece-card-edit';
  edit.textContent = 'Edit piece';
  edit.addEventListener('click', startEditing);

  const footer = document.createElement('div');
  footer.className = 'piece-card-footer';
  footer.append(details, edit);

  card.append(photo, words, footer);
  showPhoto(image, piece.id); // once in its box, which takes the photo's shape
  return card;
}

// A person's color, or black for anyone without one.
function personColor(name) {
  return personColors.get(personKey(name)) || DEFAULT_COLOR;
}

// The main card's "Edit piece", where focus returns after editing.
function focusMainCard() {
  const edit = carouselTrack.querySelector('.carousel-slide.is-main .piece-card-edit');
  if (edit) edit.focus();
  else carouselStage.focus();
}

// ---------------------------------------------------------------------------
// Ordering the albums by color: by hue around the color wheel (red, orange,
// yellow, green, blue, then violet), then within each hue from lightest to
// darkest. Colors with hardly any hue (black, white, greys, and anyone
// without a color) come last, also lightest to darkest. Albums with the same
// color stay in name order.
const HUE_GROUPS = [ // [the hue (degrees) where each group starts, its name]
  [0, 'red'], [15, 'orange'], [45, 'yellow'], [70, 'green'], [170, 'blue'], [260, 'violet'], [345, 'red'],
];
const NEUTRAL_SATURATION = 0.12; // below this a color counts as having no hue

// A "#rrggbb" color's hue (0-360), saturation (0-1) and brightness: how light
// it looks (its relative luminance, as used for contrast).
function colorOrder(hex) {
  const [r, g, b] = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lightness = (max + min) / 2;
  const chroma = max - min;
  const saturation = chroma === 0 ? 0 : chroma / (1 - Math.abs(2 * lightness - 1));
  let hue = 0;
  if (chroma) {
    if (max === r) hue = 60 * (((g - b) / chroma) % 6);
    else if (max === g) hue = 60 * ((b - r) / chroma + 2);
    else hue = 60 * ((r - g) / chroma + 4);
  }
  hue = (hue + 360) % 360;
  const group = saturation < NEUTRAL_SATURATION
    ? HUE_GROUPS.length // neutrals last
    : ['red', 'orange', 'yellow', 'green', 'blue', 'violet'].indexOf(
      HUE_GROUPS.filter(([start]) => hue >= start).pop()[1]);
  return { group, brightness: 1.05 / contrastOnWhite(hex) - 0.05 };
}

// Sorts people (already A-Z) by their album's color, in place.
function sortByColor(people) {
  const order = new Map(people.map((person) => [person, colorOrder(personColor(person.name))]));
  people.sort((a, b) => order.get(a).group - order.get(b).group
    || order.get(b).brightness - order.get(a).brightness);
  return people;
}

// ---------------------------------------------------------------------------
// Catalogue: a shelf of books, one album per person, A-Z, Z-A or by color. A book is wider the
// more pieces its person has, and opening it shows their pieces in the grid.

const bookshelf = document.getElementById('bookshelf');
const catalogueOrder = document.getElementById('catalogue-order');

function renderCatalogue() {
  const people = getPeople(); // A-Z
  if (catalogueOrder.value === 'za') people.reverse();
  if (catalogueOrder.value === 'color') sortByColor(people);

  bookshelf.replaceChildren(...people.map((person) => {
    const item = document.createElement('li');

    const book = document.createElement('button');
    book.type = 'button';
    book.className = 'book';
    book.style.setProperty('--pieces', person.count); // sets the width in style.css
    book.setAttribute('aria-label', `${person.name}, ${person.count} ${person.count === 1 ? 'piece' : 'pieces'}`);
    book.title = person.name; // shows the full name if a long one is cut off

    const label = document.createElement('span');
    label.className = 'book-label';
    label.textContent = person.name;

    // The book is filled with the person's color (black for anyone without
    // one), its name in black or white, whichever reads better on it.
    const color = personColor(person.name);
    book.style.setProperty('--book', color);
    book.style.setProperty('--book-text', readableTextOn(color));

    book.append(label);
    book.addEventListener('click', () => {
      choosePerson(person.name);
      showView('grid');
    });

    item.append(book);
    return item;
  }));
  placeShelf();
}

catalogueOrder.addEventListener('change', () => {
  renderCatalogue();
  bookshelf.scrollLeft = 0;
  fadeShelfEdges();
});

// The shelf's edges fade out on the side(s) with more books to scroll to.
function fadeShelfEdges() {
  const room = bookshelf.scrollWidth - bookshelf.clientWidth;
  bookshelf.classList.toggle('more-before', bookshelf.scrollLeft > 1);
  bookshelf.classList.toggle('more-after', bookshelf.scrollLeft < room - 1);
}
bookshelf.addEventListener('scroll', fadeShelfEdges, { passive: true });

// The books sit in the middle of the window, top to bottom: the space above
// the shelf is set so the books' middle is at the window's, though never so
// little that they'd move up into the controls above (on short windows and
// phones they stay just below them).
function centerShelf() {
  const book = bookshelf.querySelector('.book');
  if (catalogueView.hidden || !book) {
    catalogueView.style.paddingTop = '';
    return;
  }
  catalogueView.style.paddingTop = '';
  const box = book.getBoundingClientRect();
  const space = window.innerHeight / 2 - box.height / 2 - (box.top + window.scrollY);
  catalogueView.style.paddingTop = `${Math.max(0, Math.round(space))}px`;
}

function placeShelf() {
  centerShelf();
  fadeShelfEdges();
}
window.addEventListener('resize', placeShelf);

// A shelf wider than the page scrolls sideways as it's scrolled over (mouse
// wheel or trackpad), the books moving with the scrolling as it happens. At
// either end of the shelf, the page scrolls as usual.
bookshelf.addEventListener('wheel', (event) => {
  if (event.ctrlKey) return; // zooming
  if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return; // sideways: the shelf scrolls itself
  const room = bookshelf.scrollWidth - bookshelf.clientWidth;
  if (room <= 0) return; // every book fits
  const scrolled = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY; // lines to pixels
  const next = Math.min(room, Math.max(0, bookshelf.scrollLeft + scrolled));
  if (Math.round(next) === Math.round(bookshelf.scrollLeft)) return; // at an end
  event.preventDefault();
  bookshelf.scrollLeft = next;
}, { passive: false });

// ---------------------------------------------------------------------------
// Editing: "Edit piece" on the main card opens the piece's card to edit, the
// same card as adding a piece (piece-form.js), filled in with everything the
// piece has: its photo, title, people and their colors, the date it was
// collected, what it means to each person, and whether it's a gift idea. It
// takes the place of the row of cards and the circles while it's open. "Save"
// saves the changes; "Cancel" (or Escape) leaves them; "Delete" asks first.
// "Edit photo" opens the photo editor and saves the edited photo right away;
// "Choose another" replaces the photo right away.

const editSlot = document.getElementById('edit-card');
const carouselText = [carouselStage, document.getElementById('carousel-stack')];
let editing = false;
let editCard = null; // the card being edited, while it's open

function startEditing() {
  const piece = pieces[carouselIndex];
  if (!piece) return;
  editing = true;

  // Each person's words start with what was written for them. Older pieces
  // have one description for everyone, so each person starts with that.
  const people = getPiecePeople(piece);
  const words = {};
  getPieceDescriptions(piece).forEach(({ person, text }) => {
    if (person) words[person] = text;
    else people.forEach((name) => { words[name] = text; });
  });

  editCard = createPieceForm({
    mode: 'edit',
    idPrefix: 'edit',
    start: {
      photoUrl: imageUrls.get(piece.id),
      title: piece.title,
      people: people.map((name) => ({ name, color: personColors.get(personKey(name)), text: words[name] || '' })),
      dateCollected: collectedDate(piece),
      giftIdea: giftIdeaIds.has(piece.id),
    },
    onSubmit: (values) => saveEdits(piece, values),
    onCancel: () => {
      stopEditing();
      focusMainCard();
    },
    onDelete: () => deleteDialog.showModal(),
    async onEditPhoto() {
      const result = await openPhotoEditor(piece.originalImage || piece.image, piece.photoEdits || NO_PHOTO_EDITS);
      if (!result) return null;
      return (await savePhotoEdit(piece, result)) ? imageUrls.get(piece.id) : null;
    },
    async onChoosePhoto(file) {
      return (await replacePhoto(piece, file)) ? imageUrls.get(piece.id) : null;
    },
  });

  editSlot.replaceChildren(editCard.element);
  carouselText.forEach((element) => {
    element.hidden = true;
  });
  editSlot.hidden = false;
  editCard.focus();
}

function stopEditing() {
  editing = false;
  editCard = null;
  editSlot.hidden = true;
  editSlot.replaceChildren();
  carouselText.forEach((element) => {
    element.hidden = false;
  });
  layoutCarousel();
}

const setEditStatus = (text) => {
  if (editCard) editCard.setStatus(text);
};

// Saves a piece's edited photo, with the original and the settings kept so it
// can be edited again from the original. Settings that change nothing put the
// original back.
function savePhotoEdit(piece, { edits, image }) {
  const original = piece.originalImage || piece.image;
  return image
    ? storePhoto(piece, { image, originalImage: original, photoEdits: edits })
    : storePhoto(piece, { image: original });
}

// "Choose another": a new photo for the piece, with no edits.
function replacePhoto(piece, file) {
  return storePhoto(piece, { image: file });
}

// Saves a piece's photo (with its original and settings when it's edited)
// right away, and shows it everywhere. Returns whether it was saved.
async function storePhoto(piece, { image, originalImage, photoEdits }) {
  const updated = { ...piece, image };
  delete updated.originalImage;
  delete updated.photoEdits;
  if (originalImage) {
    updated.originalImage = originalImage;
    updated.photoEdits = photoEdits;
  }

  setEditStatus('Saving the photo…');
  try {
    await updatePiece(updated);
  } catch (error) {
    setEditStatus("Sorry, the photo couldn't be saved. Please try again.");
    return false;
  }

  // The same object is in allPieces, so every view picks up the new photo.
  piece.image = image;
  delete piece.originalImage;
  delete piece.photoEdits;
  if (originalImage) {
    piece.originalImage = originalImage;
    piece.photoEdits = photoEdits;
  }
  URL.revokeObjectURL(imageUrls.get(piece.id));
  imageUrls.set(piece.id, URL.createObjectURL(piece.image));
  forgetHalftone(piece.id);
  refreshPhotos();
  if (photoFilter === 'halftone') makeMissingHalftones();
  setEditStatus('Photo saved.');
  return true;
}

// Deleting: "Delete" asks first in a pop-up. "Go back" (where focus starts, so
// Enter can't delete by accident) or Escape returns to editing; "I'm sure"
// removes the piece from the archive and from every view.
const deleteDialog = document.getElementById('delete-dialog');

document.getElementById('delete-cancel').addEventListener('click', () => deleteDialog.close());

document.getElementById('delete-confirm').addEventListener('click', async () => {
  const piece = pieces[carouselIndex];
  try {
    await deletePiece(piece.id);
  } catch (error) {
    deleteDialog.close();
    setEditStatus('Sorry, this piece could not be deleted. Please try again.');
    return;
  }

  deleteDialog.close();
  stopEditing();

  allPieces = allPieces.filter((other) => other !== piece);
  giftIdeaIds.delete(piece.id);
  URL.revokeObjectURL(imageUrls.get(piece.id));
  forgetHalftone(piece.id);
  imageUrls.delete(piece.id);

  // That was the last piece: show the empty archive.
  if (allPieces.length === 0) {
    showMessage('No pieces yet. <a href="submit.html">Add your first one.</a>');
    return;
  }

  // If that was the last piece for the person being shown, show everyone.
  if (personFilter && !allPieces.some((other) => isTaggedWith(other, personFilter))) {
    personFilter = '';
    history.replaceState(null, '', location.pathname + location.hash);
  }

  // Stay at the same place in the carousel, which now shows the next piece.
  const position = carouselIndex;
  sortAndFilterPieces();
  carouselIndex = Math.min(position, pieces.length - 1);
  renderGrid();
  renderCarousel();
  renderCatalogue();
  updatePersonHeading();
  focusMainCard();
});

// Saves the edited card: title, people, their words and colors, the date and
// whether it's a gift idea. Returns a message if it couldn't be saved.
async function saveEdits(piece, { title, people, descriptions, colors, dateCollected, giftIdea }) {
  const changes = { title, people, descriptions, dateCollected };
  // Saved pieces now keep a list of people with a description for each, so
  // the old single name and description go.
  const updated = { ...piece, ...changes };
  delete updated.person;
  delete updated.description;
  try {
    await updatePiece(updated, { giftIdea });
    await savePersonColors(colors);
  } catch (error) {
    return 'Sorry, the changes could not be saved. Please try again.';
  }

  // The same object is in allPieces, so every view picks up the changes.
  Object.assign(piece, changes);
  if (giftIdea) giftIdeaIds.add(piece.id);
  else giftIdeaIds.delete(piece.id);
  delete piece.person;
  delete piece.description;
  Object.entries(colors).forEach(([name, color]) => personColors.set(personKey(name), color));

  stopEditing();

  // If the piece no longer has the person being shown, show everyone, so the
  // piece just edited stays in view.
  if (personFilter && !isTaggedWith(piece, personFilter)) {
    personFilter = '';
    history.replaceState(null, '', location.pathname + location.hash);
  }

  sortAndFilterPieces();
  carouselIndex = pieces.indexOf(piece);
  renderGrid();
  renderCarousel();
  renderCatalogue();
  updatePersonHeading();
  updateViewButtons();
  focusMainCard();

  // Its people or their colors may have changed, so its halftone (and any
  // other piece sharing a recolored person) is made again.
  if (photoFilter === 'halftone') makeMissingHalftones();
  return '';
}

// ---------------------------------------------------------------------------
// Photo filter: a look for every piece's photo in the grid and carousel,
// kept when switching views. Each visit starts on Vintage.
// - Vintage: a warm, faded film look, done with a CSS filter (style.css).
// - Color Halftone: each photo redrawn as a fine texture of dots in the colors
//   of the people tagged on it (a gradient from one person's color to the
//   next when there are several), bigger (and a little deeper) where the
//   photo is darker, so its values show, at 90% opacity. Each piece's
//   halftone is made in the browser and kept for the visit (made again if its
//   people or their colors change); the saved photos are never changed.

const photoFilterSelect = document.getElementById('photo-filter');
const PHOTO_FILTER_KEY = 'archive-photo-filter';
const PHOTO_FILTERS = ['none', 'vintage', 'halftone'];
const halftones = new Map(); // piece id -> { colors, url } of its halftone, once made
let photoFilter = 'none';

// The colors a piece's halftone is drawn in: each tagged person's color
// (black for anyone without one), each color once.
function halftoneColors(piece) {
  const colors = getPiecePeople(piece).map((name) => personColors.get(personKey(name)) || DEFAULT_COLOR);
  return [...new Set(colors.map((color) => color.toLowerCase()))];
}

// A piece's halftone, if one has been made for its current colors.
function currentHalftone(piece) {
  const halftone = halftones.get(piece.id);
  return halftone && halftone.colors === halftoneColors(piece).join(',') ? halftone : null;
}

// The picture to show for a piece: its halftone while that filter is on (once
// made), otherwise its photo.
function photoUrl(id) {
  if (photoFilter === 'halftone') {
    const piece = allPieces.find((other) => other.id === id);
    const halftone = piece && currentHalftone(piece);
    if (halftone) return halftone.url;
  }
  return imageUrls.get(id);
}

// Points every piece picture on the page at the right image for the filter.
function refreshPhotos() {
  document.querySelectorAll('img[data-piece-id]').forEach((image) => {
    const url = photoUrl(Number(image.dataset.pieceId));
    if (url && image.src !== url) image.src = url;
  });
}

function forgetHalftone(id) {
  if (halftones.has(id)) URL.revokeObjectURL(halftones.get(id).url);
  halftones.delete(id);
}

// Every visit starts on Vintage; a filter chosen during the visit is kept
// while moving between pages (until the browser tab is closed).
const DEFAULT_PHOTO_FILTER = 'vintage';
try {
  localStorage.removeItem(PHOTO_FILTER_KEY); // where it used to be remembered for good
} catch (error) {
  // Nothing to clear.
}

function savedPhotoFilter() {
  try {
    const saved = sessionStorage.getItem(PHOTO_FILTER_KEY);
    return PHOTO_FILTERS.includes(saved) ? saved : DEFAULT_PHOTO_FILTER;
  } catch (error) {
    return DEFAULT_PHOTO_FILTER;
  }
}

async function setPhotoFilter(filter) {
  photoFilter = filter;
  photoFilterSelect.value = filter;
  document.body.dataset.photoFilter = filter; // style.css draws Vintage from this
  try {
    sessionStorage.setItem(PHOTO_FILTER_KEY, filter);
  } catch (error) {
    // Not remembering is fine.
  }
  refreshPhotos();
  if (filter === 'halftone') makeMissingHalftones();
}

// Makes any halftones still missing (or out of date), swapping each in as
// it's ready.
let makingHalftones = false;
async function makeMissingHalftones() {
  if (makingHalftones) return;
  makingHalftones = true;
  for (const piece of [...allPieces]) {
    if (photoFilter !== 'halftone') break;
    if (currentHalftone(piece) || !imageUrls.has(piece.id)) continue;
    const colors = halftoneColors(piece);
    try {
      const url = await makeHalftone(imageUrls.get(piece.id), colors);
      forgetHalftone(piece.id);
      halftones.set(piece.id, { colors: colors.join(','), url });
    } catch (error) {
      continue; // that piece keeps its photo
    }
    refreshPhotos();
  }
  makingHalftones = false;
  // A change made while working (such as a new color) gets its turn now.
  if (photoFilter === 'halftone' && allPieces.some((piece) => !currentHalftone(piece))) makeMissingHalftones();
}

photoFilterSelect.addEventListener('change', () => setPhotoFilter(photoFilterSelect.value));

// Redraws a photo as a halftone texture in the given colors: one screen of
// dots at 45 degrees. With one color every dot is that color; with several,
// the dots run through them as a gradient, from the first color at the top
// left to the last at the bottom right (in tag order), blended in OKLab so
// the colors in between stay clear instead of going muddy. The dots are
// spaced at a small share of the photo (about 120 across), so the pattern
// scales with the picture and reads as a texture.
// To bring out the photo's light and dark values:
// - its own range (darkest to lightest patches) is stretched to the full
//   range first;
// - a dot covers about as much of its patch as the photo is dark there
//   (light areas are left clear, mid tones read as mid tones);
// - in the darker areas a dot is drawn in a deeper shade of its color (up to
//   SHADE_DEPTH of the way to black), so even a light color shows shadows,
//   and a richer one (up to SHADE_SATURATE more saturated), so the shadows
//   keep their color instead of going grey.
// The dots are drawn at HALFTONE_OPACITY.
const HALFTONE_OPACITY = 0.9;
const SHADE_FROM = 0.5;   // the darkness where dots start to deepen
const SHADE_DEPTH = 0.4;  // how far toward black the darkest dots go
const SHADE_SATURATE = 0.75; // how much more saturated the darkest dots get (+75%)

// Colors as OKLab [L, a, b], a space where mixing two colors looks even.
function hexToOklab(hex) {
  const linear = (start) => {
    const c = parseInt(hex.slice(start, start + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = [linear(1), linear(3), linear(5)];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  ];
}

// An OKLab color back to [r, g, b] (0 to 255).
function oklabToRgb([L, A, B]) {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.2914855480 * B) ** 3;
  const gamma = (c) => {
    const v = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
    return Math.round(Math.min(1, Math.max(0, v)) * 255);
  };
  return [
    gamma(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    gamma(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    gamma(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s),
  ];
}

// The color `t` (0 to 1) of the way along a gradient through the colors.
function gradientAt(stops, t) {
  if (stops.length === 1) return stops[0];
  const position = Math.min(1, Math.max(0, t)) * (stops.length - 1);
  const index = Math.min(stops.length - 2, Math.floor(position));
  const mix = position - index;
  return stops[index].map((value, i) => value + (stops[index + 1][i] - value) * mix);
}

// An [r, g, b] color for a dot in the shadows: `shade` (0 to 1) says how far
// into them it is. It's taken up to SHADE_DEPTH of the way to black and made
// up to SHADE_SATURATE more saturated (its HSL saturation, so the hue and
// lightness stay the same).
function deepen([r, g, b], shade) {
  if (shade <= 0) return `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;
  const keep = 1 - shade * SHADE_DEPTH;
  const channels = [r * keep, g * keep, b * keep];
  const high = Math.max(...channels);
  const low = Math.min(...channels);
  const middle = (high + low) / 2; // the lightness, in 0 to 255
  const chroma = high - low;
  // The most chroma this lightness allows (full saturation), and the boost.
  const limit = 255 - Math.abs(2 * middle - 255);
  const target = Math.min(limit, chroma * (1 + shade * SHADE_SATURATE));
  const stretch = chroma > 0 ? target / chroma : 1;
  const [nr, ng, nb] = channels.map((c) => Math.round(middle + (c - middle) * stretch));
  return `rgb(${nr}, ${ng}, ${nb})`;
}

function makeHalftone(url, colors) {
  return new Promise((resolve, reject) => {
    const source = new Image();
    source.onerror = reject;
    source.onload = () => {
      const scale = Math.min(1, 900 / Math.max(source.naturalWidth, source.naturalHeight));
      const width = Math.max(1, Math.round(source.naturalWidth * scale));
      const height = Math.max(1, Math.round(source.naturalHeight * scale));
      const cell = Math.max(2, Math.max(width, height) / 120);

      // How dark each patch is: draw the photo at one pixel per dot (the
      // browser averages each patch) and read it back.
      const columns = Math.max(1, Math.ceil(width / cell));
      const rows = Math.max(1, Math.ceil(height / cell));
      const small = document.createElement('canvas');
      small.width = columns;
      small.height = rows;
      const smallContext = small.getContext('2d', { willReadFrequently: true });
      smallContext.drawImage(source, 0, 0, columns, rows);
      const pixels = smallContext.getImageData(0, 0, columns, rows).data;
      const patches = new Float32Array(columns * rows);
      for (let i = 0; i < patches.length; i += 1) {
        patches[i] = 1 - (0.299 * pixels[i * 4] + 0.587 * pixels[i * 4 + 1] + 0.114 * pixels[i * 4 + 2]) / 255;
      }

      // The photo's own range, ignoring the odd stray patch at either end
      // (a nearly flat photo isn't blown up into noise).
      const sorted = Float32Array.from(patches).sort();
      const lightest = sorted[Math.floor(sorted.length * 0.01)];
      const darkest = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))];
      const spread = Math.max(0.2, darkest - lightest);
      const darkness = (x, y) => {
        const column = Math.min(columns - 1, Math.max(0, Math.floor(x / cell)));
        const row = Math.min(rows - 1, Math.max(0, Math.floor(y / cell)));
        return Math.min(1, Math.max(0, (patches[row * columns + column] - lightest) / spread));
      };

      // A dot whose area is `share` of its patch: separate circles up to
      // about 79%, joining into solid color at 100%.
      const TOUCHING = Math.PI / 4;
      const radiusFor = (share) => (share <= TOUCHING
        ? cell * Math.sqrt(share / Math.PI)
        : cell * (0.5 + (Math.SQRT1_2 - 0.5) * ((share - TOUCHING) / (1 - TOUCHING))));

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, width, height);
      context.globalCompositeOperation = 'multiply';
      context.globalAlpha = HALFTONE_OPACITY;

      // The gradient's stops, and each dot's color along it (top left to
      // bottom right), worked out in OKLab and turned back into red, green, blue.
      const stops = (colors.length ? colors : [DEFAULT_COLOR]).map(hexToOklab);
      const colorAt = (x, y) => oklabToRgb(gradientAt(stops, (x / width + y / height) / 2));

      const angle = Math.PI / 4;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const reach = Math.hypot(width, height) / 2 + cell; // covers the corners at this angle
      for (let v = -reach; v <= reach; v += cell) {
        for (let u = -reach; u <= reach; u += cell) {
          const x = width / 2 + u * cos - v * sin;
          const y = height / 2 + u * sin + v * cos;
          if (x < -cell || y < -cell || x > width + cell || y > height + cell) continue;
          const dark = darkness(x, y);
          if (dark < 0.03) continue; // the lightest areas are left clear
          const shade = Math.max(0, (dark - SHADE_FROM) / (1 - SHADE_FROM));
          context.fillStyle = deepen(colorAt(x, y), shade);
          context.beginPath();
          context.arc(x, y, radiusFor(dark), 0, Math.PI * 2);
          context.fill();
        }
      }

      canvas.toBlob((blob) => (blob ? resolve(URL.createObjectURL(blob)) : reject()), 'image/png');
    };
    source.src = url;
  });
}

loadArchive();
