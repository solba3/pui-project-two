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

  viewButtons.forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.view === view));
  });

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


// The grid's heading: "Pieces of Us", or for one person's pieces "Pieces of"
// and their name, followed by a dot in their color.
function updatePersonHeading() {
  const person = personFilter && getPeople().find((entry) => personKey(entry.name) === personKey(personFilter));
  if (person) gridTitle.replaceChildren('Pieces of ', nameWithDot(person.name));
  else gridTitle.textContent = 'Pieces of Us';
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
  fitPieceCard();
}

// The card's largest size (times the original), and the share of the
// window's height it may take: 15% is left clear above it and below it.
const CARD_SCALE = 1.5;
const CARD_HEIGHT_SHARE = 0.7;
const sideBySideCard = window.matchMedia('(min-width: 761px)');

// Where the photo sits beside the bubbles, the card is shrunk (everything on
// it together, through --scale) until it fits the middle 70% of the window's
// height, then placed 15% from the top, or centred if it's shorter. Stacked
// in one column (narrow screens and phones), it keeps its size and the
// dialog scrolls.
function fitPieceCard() {
  if (!pieceDialog.open) return;
  if (!sideBySideCard.matches) {
    pieceDialog.style.removeProperty('--scale');
    pieceDialog.style.marginTop = '';
    return;
  }
  const card = pieceDialog.querySelector('.piece-card');
  const room = window.innerHeight * CARD_HEIGHT_SHARE;
  let scale = CARD_SCALE;
  pieceDialog.style.setProperty('--scale', scale);
  let height = card.getBoundingClientRect().height;
  // Its height follows the scale closely, so a few steps settle it.
  for (let step = 0; step < 4 && height > room + 0.5; step += 1) {
    scale *= room / height;
    pieceDialog.style.setProperty('--scale', scale);
    height = card.getBoundingClientRect().height;
  }
  const clear = window.innerHeight * (1 - CARD_HEIGHT_SHARE) / 2;
  pieceDialog.style.marginTop = `${Math.max(clear, (window.innerHeight - height) / 2)}px`;
}

// Fitted again once the photo's shape is known, and when the window changes.
pieceCardImage.addEventListener('load', fitPieceCard);
window.addEventListener('resize', fitPieceCard);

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
  URL.revokeObjectURL(imageUrls.get(piece.id));
  forgetHalftone(piece.id);
  imageUrls.delete(piece.id);

  // That was the last piece: show the empty archive.
  if (allPieces.length === 0) {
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
  renderCatalogue();
  updatePersonHeading();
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
  renderCatalogue();
  updatePersonHeading();
  editButton.focus();

  // Its people or their colors may have changed, so its halftone (and any
  // other piece sharing a recolored person) is made again.
  if (photoFilter === 'halftone') makeMissingHalftones();
});

// ---------------------------------------------------------------------------
// Photo filter: a look for every piece's photo in the grid and carousel,
// kept when switching views. Each visit starts on Vintage.
// - Vintage: a warm, faded film look, done with a CSS filter (style.css).
// - Color Halftone: each photo redrawn as a fine texture of dots in the colors
//   of the people tagged on it, bigger where the photo is darker, with darker
//   dots in the shadows so the photo's light and dark values still show. Each piece's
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

// Redraws a photo as a halftone texture in the given colors, as in print:
// - Each color gets its own screen of dots, set at its own angle, and the
//   screens are blended (multiplied) so several colors mix instead of
//   covering each other. The dots are spaced at a small share of the photo
//   (about 130 across), so the pattern scales with the picture.
// - A dot covers about as much of its patch as the photo is dark there, so
//   the photo's light and dark values carry through. The photo's own range
//   (its darkest to its lightest patches) is stretched to the full range
//   first, so a dim or flat photo still shows its values.
// - A shadow screen, in a dark shade of the people's colors, prints only
//   where the photo is dark, so shadows stay dark even when a person's color
//   is light (such as yellow). Highlights are left white.
const HALFTONE_ANGLES = [15, 75, 0, 30, 60, 90]; // degrees, one per color
const SHADOW_ANGLE = 45;
const SHADOW_START = 0.55; // the darkness where the shadow screen begins
const SHADOW_MOST = 0.8;   // the most of a patch the shadow screen covers
const SHADOW_DEPTH = 0.25; // how much of each color is kept in the shadow shade

// The color the shadow screen is drawn in: the people's colors mixed, then
// darkened most of the way to black.
function shadowShade(colors) {
  const channels = [1, 3, 5].map((start) => colors.reduce(
    (sum, color) => sum + parseInt(color.slice(start, start + 2), 16), 0) / colors.length);
  return `rgb(${channels.map((value) => Math.round(value * SHADOW_DEPTH)).join(', ')})`;
}

function makeHalftone(url, colors) {
  return new Promise((resolve, reject) => {
    const source = new Image();
    source.onerror = reject;
    source.onload = () => {
      const scale = Math.min(1, 900 / Math.max(source.naturalWidth, source.naturalHeight));
      const width = Math.max(1, Math.round(source.naturalWidth * scale));
      const height = Math.max(1, Math.round(source.naturalHeight * scale));
      const cell = Math.max(2, Math.max(width, height) / 130);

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

      // The photo's own range, ignoring the odd stray patch at either end.
      const sorted = Float32Array.from(patches).sort();
      const lightest = sorted[Math.floor(sorted.length * 0.01)];
      const darkest = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))];
      const spread = Math.max(0.15, darkest - lightest); // a nearly flat photo isn't blown up into noise

      const darkness = (x, y) => {
        const column = Math.min(columns - 1, Math.max(0, Math.floor(x / cell)));
        const row = Math.min(rows - 1, Math.max(0, Math.floor(y / cell)));
        return Math.min(1, Math.max(0, (patches[row * columns + column] - lightest) / spread));
      };

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, width, height);
      context.globalCompositeOperation = 'multiply';

      // A dot whose area is `share` of its patch. Up to about 79% the dots
      // are separate circles; past that they grow into their neighbours, and
      // at 100% reach the patch's corners, so the screen is solid.
      const TOUCHING = Math.PI / 4;
      const radiusFor = (share) => (share <= TOUCHING
        ? cell * Math.sqrt(share / Math.PI)
        : cell * (0.5 + (Math.SQRT1_2 - 0.5) * ((share - TOUCHING) / (1 - TOUCHING))));
      const reach = Math.hypot(width, height) / 2 + cell; // covers the corners at any angle
      const screen = (color, angleDegrees, shareAt) => {
        const angle = (angleDegrees * Math.PI) / 180;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        context.fillStyle = color;
        for (let v = -reach; v <= reach; v += cell) {
          for (let u = -reach; u <= reach; u += cell) {
            const x = width / 2 + u * cos - v * sin;
            const y = height / 2 + u * sin + v * cos;
            if (x < -cell || y < -cell || x > width + cell || y > height + cell) continue;
            const share = shareAt(darkness(x, y));
            if (share < 0.02) continue; // highlights stay white
            context.beginPath();
            context.arc(x, y, radiusFor(share), 0, Math.PI * 2);
            context.fill();
          }
        }
      };

      colors.forEach((color, index) => {
        screen(color, HALFTONE_ANGLES[index % HALFTONE_ANGLES.length], (dark) => dark);
      });
      screen(shadowShade(colors), SHADOW_ANGLE,
        (dark) => SHADOW_MOST * Math.max(0, (dark - SHADOW_START) / (1 - SHADOW_START)) ** 1.5);

      canvas.toBlob((blob) => (blob ? resolve(URL.createObjectURL(blob)) : reject()), 'image/png');
    };
    source.src = url;
  });
}

loadArchive();
