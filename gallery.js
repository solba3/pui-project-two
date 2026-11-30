// Shows the saved pieces as a grid, carousel, catalogue or floating view.

const gridView = document.getElementById('grid-view');
const carouselView = document.getElementById('carousel-view');
const catalogueView = document.getElementById('catalogue-view');
const floatingView = document.getElementById('floating-view');
const VIEWS = { grid: gridView, carousel: carouselView, catalogue: catalogueView, floating: floatingView };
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

    // Selecting a piece opens it on its own card, over the grid.
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'piece-tile';
    tile.setAttribute('aria-haspopup', 'dialog');
    tile.addEventListener('click', () => openPieceCard(piece));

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

// Looking Back: the pieces sit in a row that moves with the scrolling as it
// happens. carouselPosition is where the row is, counted in pieces (a
// fraction while it moves). The piece nearest the middle is the main one, at
// full size; the others shrink and fade the farther they are from it. When the
// scrolling stops, the row glides onto the nearest piece. The row wraps
// around, so every whole number is a place in it, showing piece (place mod
// the number of pieces).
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
  layoutCarousel();
}

// The title and date of the piece in the middle, shown with its book in the
// stack below.
function renderCarouselText() {
  const piece = pieces[carouselIndex];
  stackTitle.textContent = piece.title;
  stackDate.textContent = formatShortDate(collectedDate(piece));
  stackBooks.querySelectorAll('.stack-book').forEach((book, index) => {
    if (index === carouselIndex) book.setAttribute('aria-current', 'true');
    else book.removeAttribute('aria-current');
  });
}

// The stack below the pieces: every piece as a thin book, side by side in the
// carousel's order, colored by the person it's tagged with (a blend from top
// to bottom when there are several). The stack slides with the scrolling so
// the book of the piece being looked at stays in the middle, lifted above the
// rest, with the piece's title above it and the date it was collected below.
// Clicking a book moves to its piece.
const stackBooks = document.getElementById('stack-books');
const stackTitle = document.getElementById('stack-title');
const stackDate = document.getElementById('stack-date');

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

// Each book lifts by how close its piece is to the middle of the row.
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

// The sizes the row is drawn at: the main piece's longer side, a sneak peek's,
// and how far each peek tucks behind the main piece (as in style.css).
function carouselSizes() {
  const main = carouselStage.getBoundingClientRect().height;
  const vw = window.innerWidth / 100;
  return window.innerWidth <= 600
    ? { main, peek: 22 * vw, overlap: 16 }
    : { main, peek: Math.min(220, 22 * vw), overlap: 32 };
}

// Draws the row at carouselPosition: adds the boxes coming into view, removes
// the ones gone past, and sizes, places and fades each by its distance from
// the middle.
function layoutCarousel() {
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

  const { main, peek, overlap } = carouselSizes();
  const peekScale = peek / main;

  // Each piece's size and fade by its distance from the middle.
  const looks = new Map(places.map((place) => {
    const slide = carouselSlides.get(place) || addCarouselSlide(place);
    const distance = Math.abs(place - carouselPosition);
    const past = Math.max(0, distance - 1);
    const scale = distance <= 1
      ? 1 + (peekScale - 1) * distance  // from the middle out to a sneak peek
      : peekScale * (1 - 0.3 * past);   // from a sneak peek to gone
    const opacity = distance <= 1 ? 1 - 0.5 * distance : 0.5 * (1 - past);
    const ratio = parseFloat(slide.style.getPropertyValue('--ratio')) || 1;
    const halfWidth = (main * Math.min(1, ratio) * scale) / 2; // as drawn, in the photo's shape
    return [place, { slide, scale, opacity, halfWidth }];
  }));

  // Side by side, each piece tucked a little behind its neighbour, whatever
  // the photos' shapes. The two pieces either side of the position are placed
  // first, the middle point falling between them by how far the row has
  // moved; the rest follow outwards from them.
  const gap = (left, right) => looks.get(left).halfWidth + looks.get(right).halfWidth - overlap;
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

    // Only the main piece is described to screen readers.
    const isMain = place === nearest;
    slide.classList.toggle('is-main', isMain);
    slide.setAttribute('aria-hidden', String(!isMain));
    slide.querySelector('img').alt = isMain ? pieces[wrapIndex(place)].title : '';
  });
  liftStack();
  scrollStack();
}

function addCarouselSlide(place) {
  const piece = pieces[wrapIndex(place)];
  const slide = document.createElement('div');
  slide.className = 'piece-frame carousel-slide';
  slide.classList.toggle('is-gift', giftIdeaIds.has(piece.id));
  slide.dataset.place = place;
  const image = document.createElement('img');
  image.alt = '';
  image.draggable = false;
  fitToPhoto(image);
  // Once the photo's shape is known, the pieces beside it are spaced to it.
  image.addEventListener('load', () => {
    if (slide.isConnected) layoutCarousel();
  });
  slide.append(image, createBookmark());
  carouselTrack.append(slide);
  showPhoto(image, piece.id); // once in its box, which takes the photo's shape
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
  // In the Mindscape the whole piece (the button around the box) takes the shape.
  const box = image.closest('.floating-piece') || image.parentElement;
  if (box) box.style.setProperty('--ratio', ratio);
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

// The view is kept in the address (#carousel, #catalogue or #floating), so a
// refresh stays on it.
function showView(view) {
  if (editing) stopEditing();
  activeView = view;
  const hash = view === 'grid' ? '' : `#${view}`;
  history.replaceState(null, '', location.pathname + location.search + hash);

  viewButtons.forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.view === view));
  });

  // The phone zoom slider belongs to the Mindscape (and needs pieces to zoom).
  document.getElementById('zoom-slider-bar').hidden = view !== 'floating' || allPieces.length === 0;

  // The catalogue orders books by name; the other views order pieces.
  document.getElementById('sort-order-control').hidden = view === 'catalogue';
  document.getElementById('catalogue-order-control').hidden = view !== 'catalogue';
  // The catalogue shows no photos, so it has no photo filter.
  document.getElementById('photo-filter-control').hidden = view === 'catalogue';

  if (allPieces.length === 0) return;
  Object.entries(VIEWS).forEach(([name, section]) => {
    section.hidden = name !== view;
  });
  if (view === 'carousel') renderCarousel();
  if (view === 'floating') renderFloating();
  updateFilterStatus();
}

function currentView() {
  const view = location.hash.slice(1);
  return view in VIEWS ? view : 'grid';
}

function showMessage(html) {
  archiveMessage.innerHTML = html;
  archiveMessage.hidden = false;
  document.getElementById('zoom-slider-bar').hidden = true;
  Object.values(VIEWS).forEach((section) => {
    section.hidden = true;
  });
}

viewButtons.forEach((button) => {
  button.addEventListener('click', () => showView(button.dataset.view));
});

sortSelect.addEventListener('change', () => {
  if (editing) stopEditing();
  sortAndFilterPieces();
  carouselIndex = 0;
  renderGrid();
  renderCarousel();
  renderFloating();
});

// Clicking a piece beside the main one moves to it.
carouselTrack.addEventListener('click', (event) => {
  const slide = event.target.closest('.carousel-slide');
  if (!slide || editing || slide.classList.contains('is-main')) return;
  carouselTarget = Number(slide.dataset.place);
  glideCarousel();
});

// The row is drawn in pixels, so it's drawn again when the window changes size.
window.addEventListener('resize', () => {
  if (!carouselView.hidden && pieces.length) {
    layoutCarousel();
  }
});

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
    showMessage('No pieces yet. <a href="submit.html">Add your first piece.</a>');
    return;
  }

  imageUrls = new Map(allPieces.map((piece) => [piece.id, URL.createObjectURL(piece.image)]));

  // A name in the address that no longer has pieces shows everything instead.
  if (!allPieces.some((piece) => isTaggedWith(piece, personFilter))) {
    personFilter = '';
  }

  sortAndFilterPieces();
  renderGrid();
  renderPeopleNav();
  renderCatalogue();
  updateFilterStatus();
  setUpPeopleToggle();
  showView(currentView());
  setPhotoFilter(savedPhotoFilter());
}

// ---------------------------------------------------------------------------
// People sidebar: everyone in the archive, A-Z, with how many pieces each has.
// Choosing a name shows only that person's pieces in the grid and carousel.

const peopleToggle = document.getElementById('people-toggle');
const peopleList = document.getElementById('people-list');
const filterStatus = document.getElementById('filter-status');
const wideScreen = window.matchMedia('(min-width: 900px)');
const PEOPLE_OPEN_KEY = 'archive-people-open';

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

function renderPeopleNav() {
  const entries = [{ name: '', label: 'All pieces', count: allPieces.length }]
    .concat(getPeople().map((person) => ({ ...person, label: person.name })));

  peopleList.replaceChildren(...entries.map((entry) => {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    if (entry.name) {
      button.append(coloredName(entry.name, personColors), ` (${entry.count})`);
    } else {
      button.textContent = `${entry.label} (${entry.count})`;
    }
    if (personKey(entry.name) === personKey(personFilter)) button.setAttribute('aria-current', 'true');
    button.addEventListener('click', () => choosePerson(entry.name));
    item.append(button);
    return item;
  }));
}

function updateFilterStatus() {
  // The catalogue always shows everyone, so the filter line doesn't apply there.
  filterStatus.hidden = !personFilter || activeView === 'catalogue';
  if (personFilter) {
    const count = pieces.length;
    const person = getPeople().find((entry) => personKey(entry.name) === personKey(personFilter));
    filterStatus.replaceChildren(
      `Showing ${count} ${count === 1 ? 'piece' : 'pieces'} for `,
      coloredName(person.name, personColors),
      '.',
    );
  }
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
  renderFloating();
  renderPeopleNav();
  updateFilterStatus();

  // On a narrow screen the sidebar covers the pieces, so close it.
  if (!wideScreen.matches) setPeopleOpen(false);
}

// ---------------------------------------------------------------------------
// A piece's card: opened from the grid, over the page dimmed behind it. The
// photo, with a circle in each person's color below it (choosing one shows
// that person's album), the date it was collected and its title; beside it,
// what the piece means to each person, in a speech bubble in their color.

const pieceDialog = document.getElementById('piece-dialog');
const pieceCardPhoto = document.getElementById('piece-card-photo');
const pieceCardImage = document.getElementById('piece-card-image');
fitToPhoto(pieceCardImage);
pieceCardPhoto.append(createBookmark());

let cardPiece = null; // the piece on the card

function openPieceCard(piece) {
  cardPiece = piece;
  const people = getPiecePeople(piece);

  pieceCardPhoto.classList.toggle('is-gift', giftIdeaIds.has(piece.id));
  pieceCardImage.alt = piece.title;
  showPhoto(pieceCardImage, piece.id);

  document.getElementById('piece-card-people').replaceChildren(...people.map((name) => {
    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = 'piece-card-dot';
    dot.title = name;
    dot.setAttribute('aria-label', `See ${name}'s album`);
    dot.style.setProperty('--dot', personColor(name));
    dot.addEventListener('click', () => {
      pieceDialog.close();
      choosePerson(name);
      showView('grid');
    });
    return dot;
  }));
  document.getElementById('piece-card-date').textContent = `collected ${formatDate(collectedDate(piece))}`;
  document.getElementById('piece-card-title').textContent = piece.title;

  // One bubble per person. An older piece has one description for everyone,
  // shown under all their names in the first person's color.
  document.getElementById('piece-card-words').replaceChildren(...getPieceDescriptions(piece)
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

  pieceDialog.showModal();
}

// A person's color, or black for anyone without one.
function personColor(name) {
  return personColors.get(personKey(name)) || DEFAULT_COLOR;
}

// Clicking outside the card (on the dimmed page, which belongs to the dialog
// itself) or "Back to all pieces" closes it; so does Escape.
pieceDialog.addEventListener('click', (event) => {
  if (event.target === pieceDialog) pieceDialog.close();
});
document.getElementById('piece-card-back').addEventListener('click', () => pieceDialog.close());

// "Edit piece" closes the card and opens the piece in Looking Back, with its
// edit form ready (the form lives there, under the photo).
document.getElementById('piece-card-edit').addEventListener('click', () => {
  const index = pieces.indexOf(cardPiece);
  pieceDialog.close();
  if (index === -1) return;
  carouselIndex = index;
  showView('carousel');
  startEditing();
});

// ---------------------------------------------------------------------------
// Catalogue: a shelf of books, one album per person, A-Z or Z-A. A book is wider the
// more pieces its person has, and opening it shows their pieces in the grid.

const bookshelf = document.getElementById('bookshelf');
const catalogueOrder = document.getElementById('catalogue-order');

function renderCatalogue() {
  const people = getPeople(); // A-Z
  if (catalogueOrder.value === 'za') people.reverse();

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
}

catalogueOrder.addEventListener('change', renderCatalogue);

function setPeopleOpen(open) {
  document.body.classList.toggle('people-open', open);
  peopleToggle.setAttribute('aria-expanded', String(open));
  peopleToggle.textContent = open ? 'Hide people' : 'Show people';
}

// Open or closed is remembered; the first visit opens it on wide screens only.
function setUpPeopleToggle() {
  let saved = null;
  try {
    saved = localStorage.getItem(PEOPLE_OPEN_KEY);
  } catch (error) {
    // Storage can be unavailable (such as in a private window); use the default.
  }

  // Apply the starting state without sliding, so the page doesn't shift on load.
  document.body.classList.add('people-no-slide');
  setPeopleOpen(saved === null ? wideScreen.matches : saved === 'true');
  peopleToggle.hidden = false;
  requestAnimationFrame(() => {
    requestAnimationFrame(() => document.body.classList.remove('people-no-slide'));
  });
}

peopleToggle.addEventListener('click', () => {
  const open = !document.body.classList.contains('people-open');
  setPeopleOpen(open);
  try {
    localStorage.setItem(PEOPLE_OPEN_KEY, String(open));
  } catch (error) {
    // Not remembering is fine.
  }
});

// ---------------------------------------------------------------------------
// Editing: in the carousel, a piece's title, people and description can be
// changed. The form takes the place of the text while it is open.

const editButton = document.getElementById('edit-piece');
const editForm = document.getElementById('edit-form');
const editTitle = document.getElementById('edit-title');
const editStatus = document.getElementById('edit-status');
const carouselText = ['carousel-stack', 'edit-piece']
  .map((id) => document.getElementById(id));
let editing = false;

const editDescriptions = createDescriptionFields(document.getElementById('edit-descriptions'), {
  idPrefix: 'edit-description',
});
const editPeople = createPeopleField(document.getElementById('edit-people'), {
  inputId: 'edit-person',
  onChange: updateEditDescriptions,
});
document.getElementById('edit-person').setAttribute('aria-describedby', 'edit-person-hint');

// One box for each person tagged.
function updateEditDescriptions() {
  editDescriptions.update(editPeople.getNames(), editPeople.getTypedName());
}

function startEditing() {
  const piece = pieces[carouselIndex];
  if (!piece) return;

  editing = true;
  editTitle.value = piece.title;
  document.getElementById('edit-gift-idea').checked = giftIdeaIds.has(piece.id);

  // Each person's box starts with what was written for them. Older pieces have
  // one description for everyone, so each box starts with that.
  const people = getPiecePeople(piece);
  const existing = {};
  getPieceDescriptions(piece).forEach(({ person, text }) => {
    if (person) existing[person] = text;
    else people.forEach((name) => { existing[name] = text; });
  });
  editDescriptions.setDescriptions(existing);

  editPeople.setSavedNames(getPeople().map((person) => person.name));
  editPeople.setSavedColors(personColors);
  editPeople.setNames(people);
  editStatus.textContent = '';

  carouselText.forEach((element) => {
    element.hidden = true;
  });
  editForm.hidden = false;
  editTitle.focus();
}

function stopEditing() {
  editing = false;
  editForm.hidden = true;
  carouselText.forEach((element) => {
    element.hidden = false;
  });
}

editButton.addEventListener('click', startEditing);

// "Edit photo" (below the photo while editing) opens the photo editor on the
// piece's original photo with its saved settings, so a crop can be undone.
// Apply saves the photo right away and every view shows it; the rest of the
// form still saves with Save.
document.getElementById('edit-photo').addEventListener('click', async () => {
  const piece = pieces[carouselIndex];
  if (!piece) return;
  const result = await openPhotoEditor(piece.originalImage || piece.image, piece.photoEdits || NO_PHOTO_EDITS);
  document.getElementById('edit-photo').focus();
  if (result) await savePhotoEdit(piece, result);
});

// Saves a piece's edited photo, with the original and the settings kept so it
// can be edited again from the original. Settings that change nothing put the
// original back.
async function savePhotoEdit(piece, { edits, image }) {
  const original = piece.originalImage || piece.image;
  const updated = { ...piece, image: image || original };
  if (image) {
    updated.originalImage = original;
    updated.photoEdits = edits;
  } else {
    delete updated.originalImage;
    delete updated.photoEdits;
  }

  editStatus.textContent = 'Saving the photo…';
  try {
    await updatePiece(updated);
  } catch (error) {
    editStatus.textContent = "Sorry, the photo couldn't be saved. Please try again.";
    return;
  }

  // The same object is in allPieces, so every view picks up the new photo.
  piece.image = updated.image;
  if (image) {
    piece.originalImage = original;
    piece.photoEdits = edits;
  } else {
    delete piece.originalImage;
    delete piece.photoEdits;
  }
  URL.revokeObjectURL(imageUrls.get(piece.id));
  imageUrls.set(piece.id, URL.createObjectURL(piece.image));
  forgetHalftone(piece.id);
  refreshPhotos();
  if (photoFilter === 'halftone') makeMissingHalftones();
  editStatus.textContent = 'Photo saved.';
}

document.getElementById('edit-cancel').addEventListener('click', () => {
  stopEditing();
  editButton.focus();
});

// Deleting: "Delete" asks first in a pop-up. "Go back" (where focus starts, so
// Enter can't delete by accident) or Escape returns to editing; "I'm sure"
// removes the piece from the archive and from every view.
const deleteDialog = document.getElementById('delete-dialog');

document.getElementById('edit-delete').addEventListener('click', () => deleteDialog.showModal());
document.getElementById('delete-cancel').addEventListener('click', () => deleteDialog.close());

document.getElementById('delete-confirm').addEventListener('click', async () => {
  const piece = pieces[carouselIndex];
  try {
    await deletePiece(piece.id);
  } catch (error) {
    deleteDialog.close();
    editStatus.textContent = 'Sorry, this piece could not be deleted. Please try again.';
    return;
  }

  deleteDialog.close();
  stopEditing();

  allPieces = allPieces.filter((other) => other !== piece);
  giftIdeaIds.delete(piece.id);
  floatingLooks.delete(piece.id);
  URL.revokeObjectURL(imageUrls.get(piece.id));
  forgetHalftone(piece.id);
  imageUrls.delete(piece.id);

  // That was the last piece: show the empty archive.
  if (allPieces.length === 0) {
    setPeopleOpen(false);
    peopleToggle.hidden = true;
    filterStatus.hidden = true;
    showMessage('No pieces yet. <a href="submit.html">Add your first piece.</a>');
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
  renderPeopleNav();
  renderCatalogue();
  updateFilterStatus();
  editButton.focus();
});

editForm.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    stopEditing();
    editButton.focus();
  }
});

editForm.addEventListener('submit', async (event) => {
  event.preventDefault();

  // A name still being typed counts, as if Enter had been pressed.
  editPeople.commitTyped();

  const piece = pieces[carouselIndex];
  const people = editPeople.getNames();
  const giftIdea = document.getElementById('edit-gift-idea').checked;
  const changes = {
    title: editTitle.value.trim(),
    people,
    descriptions: editDescriptions.getDescriptions(people),
  };

  if (!changes.title || people.length === 0 || Object.values(changes.descriptions).some((text) => !text)) {
    editStatus.textContent = 'Please fill in every field before saving.';
    return;
  }

  // Saved pieces now keep a list of people with a description for each, so
  // the old single name and description go.
  const updated = { ...piece, ...changes };
  delete updated.person;
  delete updated.description;

  editStatus.textContent = 'Saving…';
  const colors = editPeople.getColors();
  try {
    await updatePiece(updated, { giftIdea });
    await savePersonColors(colors);
  } catch (error) {
    editStatus.textContent = 'Sorry, the changes could not be saved. Please try again.';
    return;
  }

  // The same object is in allPieces, so every view picks up the changes.
  Object.assign(piece, changes);
  if (giftIdea) {
    giftIdeaIds.add(piece.id);
  } else {
    giftIdeaIds.delete(piece.id);
  }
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
  renderPeopleNav();
  renderCatalogue();
  updateFilterStatus();
  editButton.focus();

  // Its people or their colors may have changed, so its halftone (and any
  // other piece sharing a recolored person) is made again.
  if (photoFilter === 'halftone') makeMissingHalftones();
});

// ---------------------------------------------------------------------------
// Floating view: pieces scattered loosely over a grid at random sizes (0.75 to
// 1.75 times the usual size), so some overlap and some don't, with lines joining
// pieces that share a person. Each piece drifts gently around its spot, and can
// be dragged somewhere else (or moved with the arrow keys) for the rest of the
// visit; reloading the page scatters them afresh.

const floatingField = document.getElementById('floating-field');
const floatingLines = document.getElementById('floating-lines');
const floatingLooks = new Map(); // piece id -> its random size, nudge, layer, drift and drag, kept for the visit
let floatingLayout = null;        // where each piece is drawn now, and the lines that end at it
let topLayer = 101;               // above every random layer, for the piece last dragged

// A random number between min and max.
function between(min, max) {
  return min + Math.random() * (max - min);
}

// A random distance of min to max, either way.
function eitherWay(min, max) {
  return between(min, max) * (Math.random() < 0.5 ? -1 : 1);
}
let floatingWidth = 0;

function floatingLook(piece) {
  if (!floatingLooks.has(piece.id)) {
    floatingLooks.set(piece.id, {
      scale: between(0.75, 1.75),
      nudgeX: between(-1, 1),
      nudgeY: between(-1, 1),
      layer: 1 + Math.floor(Math.random() * 100), // which overlapping piece sits on top
      dragX: 0, // how far the visitor has dragged it from its random spot
      dragY: 0,
      // The drift loop (see .floating-piece .piece-frame in style.css): two
      // points a few pixels away to wander through, a slight tilt, and its own
      // speed, started part-way through so the pieces don't move in step.
      drift: {
        '--drift-x1': `${eitherWay(3, 8)}px`,
        '--drift-y1': `${eitherWay(3, 8)}px`,
        '--drift-x2': `${eitherWay(3, 8)}px`,
        '--drift-y2': `${eitherWay(3, 8)}px`,
        '--drift-turn': `${eitherWay(0.5, 1.5)}deg`,
        '--drift-time': `${between(7, 12)}s`,
        '--drift-start': `${-between(0, 12)}s`,
      },
    });
  }
  return floatingLooks.get(piece.id);
}

// Lines to draw, as [from, to, person]. Each person's pieces are joined by the
// shortest set of lines that connects them all, rather than a line between
// every pair, which would cover the view for someone with many pieces. A
// line is drawn in its person's color.
function floatingConnections(centres) {
  const groups = new Map(); // person -> ids of their pieces
  pieces.forEach((piece) => {
    getPiecePeople(piece).forEach((name) => {
      const key = personKey(name);
      if (!groups.has(key)) groups.set(key, new Set());
      groups.get(key).add(piece.id);
    });
  });

  const distance = (a, b) => Math.hypot(centres.get(a).x - centres.get(b).x, centres.get(a).y - centres.get(b).y);
  const pairs = new Map();

  groups.forEach((idSet, person) => {
    const ids = [...idSet];
    const joined = [ids.shift()];
    while (ids.length) {
      let best = null;
      joined.forEach((from) => {
        ids.forEach((to, index) => {
          const length = distance(from, to);
          if (!best || length < best.length) best = { from, to, index, length };
        });
      });
      joined.push(ids.splice(best.index, 1)[0]);
      const key = [best.from, best.to].sort((a, b) => a - b).join('-');
      if (!pairs.has(key)) pairs.set(key, [best.from, best.to, person]);
    }
  });

  return [...pairs.values()];
}

function renderFloating() {
  if (floatingView.hidden) return;

  // The layout's width: the zoomable area's full width, less the stage's
  // padding. The area's outer width is used, which scrollbars don't change.
  floatingWidth = floatingViewport.getBoundingClientRect().width;
  const width = floatingWidth - 2 * STAGE_PADDING;
  const base = Math.min(150, width / 3.4); // a piece's size at 1x
  const cell = base * 1.55;                // distance between grid points
  const columns = Math.max(1, Math.floor(width / cell));
  const left = (width - columns * cell) / 2;
  const centres = new Map();
  const sizes = new Map();

  const tiles = pieces.map((piece, index) => {
    const look = floatingLook(piece);
    const size = base * look.scale;
    const column = index % columns;
    const row = Math.floor(index / columns);

    // The grid point, nudged by up to 30% of the spacing, kept inside the edges.
    const rawX = left + (column + 0.5) * cell + look.nudgeX * cell * 0.3;
    const x = Math.min(Math.max(rawX, size / 2), width - size / 2);
    const y = (row + 0.5) * cell + look.nudgeY * cell * 0.3;
    centres.set(piece.id, { x, y });
    sizes.set(piece.id, size);

    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'floating-piece';
    tile.style.setProperty('--size', `${size}px`); // the longer side; CSS fits the photo's shape to it
    tile.style.setProperty('--layer', look.layer);
    tile.title = `${piece.title} · ${formatNames(getPiecePeople(piece))}`;
    tile.setAttribute('aria-label', `${tile.title}. Drag, or use the arrow keys, to move it.`);
    tile.setAttribute('aria-haspopup', 'dialog');
    makeDraggable(tile, piece, look, () => openPieceCard(piece)); // a click opens its card

    const frame = document.createElement('span');
    frame.className = 'piece-frame';
    frame.classList.toggle('is-gift', giftIdeaIds.has(piece.id));
    Object.entries(look.drift).forEach(([name, value]) => frame.style.setProperty(name, value));
    const image = document.createElement('img');
    fitToPhoto(image);
    image.alt = '';
    image.draggable = false; // so dragging moves the piece, not a copy of the image
    frame.append(image, createBookmark());
    tile.append(frame);
    showPhoto(image, piece.id); // once in the piece, which takes the photo's shape
    return tile;
  });

  // Move everything up so the highest piece sits at the top, and fit the
  // height to the lowest piece.
  const tops = pieces.map((piece) => centres.get(piece.id).y - sizes.get(piece.id) / 2);
  const bottoms = pieces.map((piece) => centres.get(piece.id).y + sizes.get(piece.id) / 2);
  const shift = Math.min(...tops);
  centres.forEach((centre) => {
    centre.y -= shift;
  });

  const height = Math.max(...bottoms) - shift;

  // The area pieces can be moved around in is everything seen at the most
  // zoomed-out view: 1 / MIN_ZOOM times the layout each way, with the layout
  // in the middle. Its top edge is just below the header.
  const worldWidth = width / MIN_ZOOM;
  const worldHeight = height / MIN_ZOOM;
  const offsetX = (worldWidth - width) / 2;
  const offsetY = (worldHeight - height) / 2;
  centres.forEach((centre) => {
    centre.x += offsetX;
    centre.y += offsetY;
  });

  floatingField.style.width = `${worldWidth}px`;
  floatingField.style.height = `${worldHeight}px`;
  floatingLines.setAttribute('width', worldWidth);
  floatingLines.setAttribute('height', worldHeight);

  floatingLayout = {
    width: worldWidth, height: worldHeight, // the area pieces can be moved in
    viewWidth: width, viewHeight: height,   // what's shown at 100%
    centres, sizes, tiles: new Map(), lineEnds: new Map(),
  };
  applyZoom();
  centreFloatingView();

  // Put each piece where it was dragged to this visit (if anywhere), kept inside the area.
  pieces.forEach((piece, index) => {
    const look = floatingLook(piece);
    const centre = centres.get(piece.id);
    floatingLayout.tiles.set(piece.id, tiles[index]);
    placeFloatingPiece(piece.id, centre.x + look.dragX, centre.y + look.dragY);
  });

  // Lines, remembering which end of each line belongs to which piece, so the
  // ends can follow a piece being dragged.
  floatingLines.replaceChildren(...floatingConnections(centres).map(([from, to, person]) => {
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    [[from, '1'], [to, '2']].forEach(([id, end]) => {
      line.setAttribute(`x${end}`, centres.get(id).x);
      line.setAttribute(`y${end}`, centres.get(id).y);
      if (!floatingLayout.lineEnds.has(id)) floatingLayout.lineEnds.set(id, []);
      floatingLayout.lineEnds.get(id).push({ line, end });
    });
    if (personColors.has(person)) line.style.stroke = personColors.get(person);
    return line;
  }));

  floatingField.replaceChildren(floatingLines, ...tiles);
  fitFloatingHeight();
  bringPiecesIntoView();
}

// Moves a piece's centre to (x, y), kept inside the area that the most
// zoomed-out view shows, along with the ends of its lines.
function placeFloatingPiece(id, x, y) {
  const { width, height, centres, sizes, tiles, lineEnds } = floatingLayout;
  const half = sizes.get(id) / 2;
  const centre = centres.get(id);
  centre.x = Math.min(Math.max(x, half), width - half);
  centre.y = Math.min(Math.max(y, half), height - half);

  const tile = tiles.get(id);
  tile.style.left = `${centre.x}px`; // the piece is centred on this point (see style.css)
  tile.style.top = `${centre.y}px`;

  (lineEnds.get(id) || []).forEach(({ line, end }) => {
    line.setAttribute(`x${end}`, centre.x);
    line.setAttribute(`y${end}`, centre.y);
  });
}

// Moves a piece by a visitor's drag or arrow key, and remembers how far it has
// moved from its random spot for the rest of the visit.
function moveFloatingPiece(piece, look, x, y) {
  const centre = floatingLayout.centres.get(piece.id);
  const before = { x: centre.x, y: centre.y };
  placeFloatingPiece(piece.id, x, y);
  look.dragX += centre.x - before.x;
  look.dragY += centre.y - before.y;
}

function bringToFront(tile, look) {
  topLayer += 1;
  look.layer = topLayer;
  tile.style.setProperty('--layer', look.layer);
}

// Pressing and moving drags a piece; pressing without moving (or Enter) opens it.
const DRAG_DISTANCE = 4; // pixels a press must move before it counts as a drag

function makeDraggable(tile, piece, look, open) {
  let start = null; // where the press began, and the piece's centre then
  let dragged = false;

  tile.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    const centre = floatingLayout.centres.get(piece.id);
    start = { x: event.clientX, y: event.clientY, centreX: centre.x, centreY: centre.y };
    dragged = false;
    tile.setPointerCapture(event.pointerId);
  });

  tile.addEventListener('pointermove', (event) => {
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!dragged && Math.hypot(dx, dy) < DRAG_DISTANCE) return;
    if (!dragged) {
      dragged = true;
      tile.classList.add('is-dragging');
      bringToFront(tile, look);
    }
    // The pointer moves in screen pixels; the layout is drawn at the zoom.
    moveFloatingPiece(piece, look, start.centreX + dx / floatingZoom, start.centreY + dy / floatingZoom);
  });

  const finish = () => {
    // A piece dragged above or below the others makes the view taller to fit it.
    if (start && dragged) {
      fitFloatingHeight();
      bringPiecesIntoView();
    }
    start = null;
    tile.classList.remove('is-dragging');
  };
  tile.addEventListener('pointerup', finish);
  tile.addEventListener('pointercancel', finish);

  // The click that ends a drag doesn't open the piece.
  tile.addEventListener('click', () => {
    if (dragged) {
      dragged = false;
      return;
    }
    open();
  });

  // Arrow keys move a focused piece: 10px, or 40px with Shift.
  const KEY_STEPS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  tile.addEventListener('keydown', (event) => {
    const direction = KEY_STEPS[event.key];
    if (!direction) return;
    event.preventDefault();
    const step = event.shiftKey ? 40 : 10;
    const centre = floatingLayout.centres.get(piece.id);
    bringToFront(tile, look);
    moveFloatingPiece(piece, look, centre.x + direction[0] * step, centre.y + direction[1] * step);
    fitFloatingHeight();
    bringPiecesIntoView();
  });
}

// ---------------------------------------------------------------------------
// Zooming the Mindscape: only the pieces and lines are scaled, so the page's
// menus stay the same size. The buttons zoom around the middle of the view;
// pinching a trackpad (or Ctrl/Cmd with the scroll wheel) zooms around the
// pointer; + / - / 0 work too; on phones a slider pinned to the bottom of the
// screen does the same. Except at the most zoomed-out view, the area scrolls,
// and dragging its empty background moves around. The zoom lasts for the visit.

const floatingViewport = document.getElementById('floating-viewport');
const floatingStage = document.getElementById('floating-stage');
const zoomOutButton = document.getElementById('zoom-out');
const zoomInButton = document.getElementById('zoom-in');
const zoomResetButton = document.getElementById('zoom-reset');
const zoomSlider = document.getElementById('zoom-slider');
const zoomSliderValue = document.getElementById('zoom-slider-value');
const STAGE_PADDING = 16; // room for pieces drifting or growing past the edge
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 2.5;
const ZOOM_STEP = 1.25;  // each button press or key
let floatingZoom = 1;

// Sizes the stage to the zoomed area and scales the field. The view's height
// is set by fitFloatingHeight: closer in than 100% it scrolls.
function applyZoom() {
  if (!floatingLayout) return;
  const { width, height } = floatingLayout;
  floatingField.style.transform = `scale(${floatingZoom})`;
  floatingStage.style.width = `${width * floatingZoom + 2 * STAGE_PADDING}px`;
  floatingStage.style.height = `${height * floatingZoom + 2 * STAGE_PADDING}px`;
  fitFloatingHeight();
  floatingViewport.classList.toggle('can-pan', floatingZoom > MIN_ZOOM);

  zoomResetButton.textContent = `${Math.round(floatingZoom * 100)}%`;
  zoomSlider.value = Math.round(floatingZoom * 100);
  zoomSliderValue.textContent = zoomResetButton.textContent;
  zoomOutButton.disabled = floatingZoom <= MIN_ZOOM;
  zoomInButton.disabled = floatingZoom >= MAX_ZOOM;
}

// The top and bottom of all the pieces, wherever they've been dragged, in the
// area's own (100%) pixels.
function floatingExtent() {
  const { centres, sizes } = floatingLayout;
  let top = Infinity;
  let bottom = -Infinity;
  centres.forEach((centre, id) => {
    const half = sizes.get(id) / 2;
    top = Math.min(top, centre.y - half);
    bottom = Math.max(bottom, centre.y + half);
  });
  return { top, bottom };
}

// The view is tall enough for every piece, wherever pieces have been dragged:
// at least the 100% layout's height, and taller when pieces reach further up
// or down. Up to 100% zoom all the pieces fit; closer in, it keeps the 100%
// height and scrolls.
function fitFloatingHeight() {
  if (!floatingLayout || floatingLayout.centres.size === 0) return;
  const { top, bottom } = floatingExtent();
  const piecesHeight = (bottom - top) * Math.min(floatingZoom, 1);
  floatingViewport.style.height = `${Math.max(floatingLayout.viewHeight, piecesHeight) + 2 * STAGE_PADDING}px`;
}

// Up to 100% zoom, scrolls the view (as little as it can) so every piece is
// in it, top to bottom.
function bringPiecesIntoView() {
  if (!floatingLayout || floatingLayout.centres.size === 0 || floatingZoom > 1) return;
  const { top, bottom } = floatingExtent();
  const fieldTop = floatingStage.offsetTop + STAGE_PADDING;
  const highest = fieldTop + top * floatingZoom - STAGE_PADDING;    // the top piece's edge, with room
  const lowest = fieldTop + bottom * floatingZoom + STAGE_PADDING - floatingViewport.clientHeight;
  floatingViewport.scrollTop = Math.min(Math.max(floatingViewport.scrollTop, lowest), highest);
}

// Scrolls so the middle of the area (where the layout starts) is in the
// middle of the view.
function centreFloatingView() {
  const { width, height } = floatingLayout;
  floatingViewport.scrollLeft = (width / 2) * floatingZoom + STAGE_PADDING - floatingViewport.clientWidth / 2;
  floatingViewport.scrollTop = (height / 2) * floatingZoom + STAGE_PADDING - floatingViewport.clientHeight / 2;
}

// Zooms to `zoom`, keeping the point under `anchor` (a pointer position on
// screen, or the middle of the view) in the same place.
function zoomTo(zoom, anchor) {
  const next = Math.min(Math.max(zoom, MIN_ZOOM), MAX_ZOOM);
  if (next === floatingZoom || !floatingLayout) return;

  const box = floatingViewport.getBoundingClientRect();
  const ax = anchor ? anchor.x - box.left : floatingViewport.clientWidth / 2;
  const ay = anchor ? anchor.y - box.top : floatingViewport.clientHeight / 2;
  const fieldLeft = floatingStage.offsetLeft + STAGE_PADDING;
  const fieldTop = floatingStage.offsetTop + STAGE_PADDING;
  const x = (floatingViewport.scrollLeft + ax - fieldLeft) / floatingZoom;
  const y = (floatingViewport.scrollTop + ay - fieldTop) / floatingZoom;

  floatingZoom = next;
  applyZoom();
  floatingViewport.scrollLeft = x * floatingZoom + floatingStage.offsetLeft + STAGE_PADDING - ax;
  floatingViewport.scrollTop = y * floatingZoom + floatingStage.offsetTop + STAGE_PADDING - ay;
  bringPiecesIntoView();
}

zoomInButton.addEventListener('click', () => zoomTo(floatingZoom * ZOOM_STEP));
zoomOutButton.addEventListener('click', () => zoomTo(floatingZoom / ZOOM_STEP));
zoomResetButton.addEventListener('click', () => zoomTo(1));

// The phone slider zooms around the middle of the view, like the buttons.
zoomSlider.addEventListener('input', () => zoomTo(zoomSlider.value / 100));

// A trackpad pinch arrives as a wheel event with ctrlKey set. Without this,
// the browser would zoom the whole page, menus and all.
floatingViewport.addEventListener('wheel', (event) => {
  if (!event.ctrlKey && !event.metaKey) return;
  event.preventDefault();
  zoomTo(floatingZoom * Math.exp(-event.deltaY * 0.01), { x: event.clientX, y: event.clientY });
}, { passive: false });

document.addEventListener('keydown', (event) => {
  if (floatingView.hidden || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.target.closest('input, select, textarea')) return;
  if (event.key === '+' || event.key === '=') zoomTo(floatingZoom * ZOOM_STEP);
  if (event.key === '-' || event.key === '_') zoomTo(floatingZoom / ZOOM_STEP);
  if (event.key === '0') zoomTo(1);
});

// Dragging the empty background moves around a zoomed-in view.
let panStart = null;
floatingViewport.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || event.target.closest('.floating-piece')) return;
  panStart = { x: event.clientX, y: event.clientY, left: floatingViewport.scrollLeft, top: floatingViewport.scrollTop };
  floatingViewport.setPointerCapture(event.pointerId);
  floatingViewport.classList.add('is-panning');
});
floatingViewport.addEventListener('pointermove', (event) => {
  if (!panStart) return;
  floatingViewport.scrollLeft = panStart.left - (event.clientX - panStart.x);
  floatingViewport.scrollTop = panStart.top - (event.clientY - panStart.y);
});
['pointerup', 'pointercancel'].forEach((type) => {
  floatingViewport.addEventListener(type, () => {
    panStart = null;
    floatingViewport.classList.remove('is-panning');
  });
});

// Lay the pieces out again when the space changes width, such as when the
// window is resized or the people sidebar opens.
new ResizeObserver(() => {
  if (floatingViewport.getBoundingClientRect().width !== floatingWidth) renderFloating();
}).observe(floatingViewport);

// ---------------------------------------------------------------------------
// Photo filter: a look for every piece's photo in the grid, carousel and
// Mindscape, kept when switching views (and remembered by this browser).
// - Vintage: a warm, faded film look, done with a CSS filter (style.css).
// - Color Halftone: each photo redrawn as a fine texture of dots in the colors
//   of the people tagged on it, bigger where the photo is darker. Each piece's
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

function savedPhotoFilter() {
  try {
    const saved = localStorage.getItem(PHOTO_FILTER_KEY);
    return PHOTO_FILTERS.includes(saved) ? saved : 'none';
  } catch (error) {
    return 'none';
  }
}

async function setPhotoFilter(filter) {
  photoFilter = filter;
  photoFilterSelect.value = filter;
  document.body.dataset.photoFilter = filter; // style.css draws Vintage from this
  try {
    localStorage.setItem(PHOTO_FILTER_KEY, filter);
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

// Redraws a photo as a halftone texture in the given colors: each color gets
// its own screen of dots, set at its own angle as in print, and the screens
// are blended (multiplied) so several colors mix instead of covering each
// other. A dot's size follows how dark the photo is beneath it. The dots are
// spaced at a small share of the photo (about 120 across), so the pattern
// scales with the picture and reads as a texture.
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
      const darkness = (x, y) => {
        const column = Math.min(columns - 1, Math.max(0, Math.floor(x / cell)));
        const row = Math.min(rows - 1, Math.max(0, Math.floor(y / cell)));
        const i = (row * columns + column) * 4;
        return 1 - (0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2]) / 255;
      };

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, width, height);
      context.globalCompositeOperation = 'multiply';

      const ANGLES = [45, 15, 75, 0, 30, 60]; // degrees, one per color
      const reach = Math.hypot(width, height) / 2 + cell; // covers the corners at any angle
      colors.forEach((color, index) => {
        const angle = (ANGLES[index % ANGLES.length] * Math.PI) / 180;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        context.fillStyle = color;
        for (let v = -reach; v <= reach; v += cell) {
          for (let u = -reach; u <= reach; u += cell) {
            const x = width / 2 + u * cos - v * sin;
            const y = height / 2 + u * sin + v * cos;
            if (x < -cell || y < -cell || x > width + cell || y > height + cell) continue;
            // Bigger where darker, overlapping into solid color in the
            // darkest areas; a faint speck even where it's lightest.
            const radius = Math.min(cell * 0.62, (cell / 2) * (0.15 + Math.sqrt(darkness(x, y))));
            context.beginPath();
            context.arc(x, y, radius, 0, Math.PI * 2);
            context.fill();
          }
        }
      });

      canvas.toBlob((blob) => (blob ? resolve(URL.createObjectURL(blob)) : reject()), 'image/png');
    };
    source.src = url;
  });
}

loadArchive();
