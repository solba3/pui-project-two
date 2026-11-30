// The "add a piece" card on the submit page:
// - the photo (chosen with "Choose File" or dragged onto the frame, then
//   optionally edited) and its title on the left;
// - on the right, a name tag for each person it's for, the date it was
//   collected, and a speech bubble for each person to say what it means to
//   them, in their color;
// - a bookmark in the corner that saves it as a gift idea.

const submitForm = document.getElementById('submit-form');
const submitStatus = document.getElementById('submit-status');

// ---------------------------------------------------------------------------
// The photo: "Choose File" inside the frame, or a picture dragged onto it.
// Once chosen, the frame takes the photo's shape and shows it, with buttons
// below to choose another or edit it (crop, brightness and saturation). The
// edited photo is what gets saved, along with the original and its settings.

const imageInput = document.getElementById('piece-image');
const photoDrop = document.getElementById('photo-drop');
const photoEmpty = document.getElementById('photo-empty');
const photoCaption = document.getElementById('photo-caption');
const previewImage = document.getElementById('display-image');
const photoActions = document.getElementById('photo-actions');
const editPhotoButton = document.getElementById('edit-photo');
const PHOTO_CAPTION = 'or upload file here';

let photoOriginal = null; // the photo as chosen
let photoEdits = null;    // the editor's settings, once applied
let photoEdited = null;   // the edited photo, when the settings change anything
let previewUrl = null;

document.getElementById('choose-photo').addEventListener('click', () => imageInput.click());
document.getElementById('change-photo').addEventListener('click', () => imageInput.click());
// Clicking anywhere in the empty frame chooses a file too.
photoDrop.addEventListener('click', (event) => {
  if (!photoOriginal && !event.target.closest('button')) imageInput.click();
});

// Cancelling the file chooser keeps the photo already chosen.
imageInput.addEventListener('change', () => usePhoto(imageInput.files[0]));

// A newly chosen photo starts with no edits.
function usePhoto(file) {
  if (!file) return;
  photoOriginal = file;
  photoEdits = null;
  photoEdited = null;
  photoCaption.textContent = PHOTO_CAPTION;
  showPreview(file);
}

function showPreview(blob) {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = URL.createObjectURL(blob);
  previewImage.src = previewUrl;
}

previewImage.addEventListener('load', () => {
  photoDrop.style.setProperty('--ratio', previewImage.naturalWidth / previewImage.naturalHeight);
  photoDrop.classList.add('has-photo');
  previewImage.hidden = false;
  photoEmpty.hidden = true;
  photoActions.hidden = false;
});

previewImage.addEventListener('error', () => {
  photoOriginal = null;
  photoCaption.textContent = "that picture couldn't be opened: please choose another";
});

editPhotoButton.addEventListener('click', async () => {
  if (!photoOriginal) return;
  const result = await openPhotoEditor(photoOriginal, photoEdits || NO_PHOTO_EDITS);
  editPhotoButton.focus();
  if (!result) return; // cancelled

  photoEdits = result.edits;
  photoEdited = result.image;
  showPreview(photoEdited || photoOriginal);
});

// Dragging a picture onto the frame chooses it. The frame is highlighted
// while a file is held over it.
const carriesFiles = (event) => [...event.dataTransfer.types].includes('Files');

photoDrop.addEventListener('dragover', (event) => {
  if (!carriesFiles(event)) return;
  event.preventDefault(); // allows the drop
  event.dataTransfer.dropEffect = 'copy';
  photoDrop.classList.add('is-drag-over');
});

photoDrop.addEventListener('dragleave', (event) => {
  if (!photoDrop.contains(event.relatedTarget)) photoDrop.classList.remove('is-drag-over');
});

photoDrop.addEventListener('drop', (event) => {
  event.preventDefault();
  photoDrop.classList.remove('is-drag-over');
  const file = [...event.dataTransfer.files].find((item) => item.type.startsWith('image/'));
  if (!file) {
    photoCaption.textContent = "that isn't an image: please drop a picture";
    return;
  }
  usePhoto(file);
});

// A file dropped anywhere else on the page would make the browser open it,
// leaving the form and losing what was typed, so it is ignored.
['dragover', 'drop'].forEach((type) => {
  window.addEventListener(type, (event) => {
    if (!carriesFiles(event) || photoDrop.contains(event.target)) return;
    event.preventDefault();
    if (type === 'dragover') event.dataTransfer.dropEffect = 'none';
  });
});

// ---------------------------------------------------------------------------
// Gift idea: the bookmark in the corner. Clicking it fills it in (saved as a
// gift idea) or empties it. Pointing at it shows a small label beside the
// cursor; focusing it with the keyboard shows the label under it.

const giftButton = document.getElementById('gift-idea');
const giftLabel = document.getElementById('gift-label');
const isGiftIdea = () => giftButton.getAttribute('aria-pressed') === 'true';

giftButton.addEventListener('click', () => {
  giftButton.setAttribute('aria-pressed', String(!isGiftIdea()));
});

function showGiftLabel(x, y) {
  giftLabel.hidden = false;
  // Kept inside the window, on the cursor's left near the right edge.
  const width = giftLabel.offsetWidth;
  const left = x + 14 + width > window.innerWidth - 8 ? x - 14 - width : x + 14;
  giftLabel.style.left = `${Math.max(8, left)}px`;
  giftLabel.style.top = `${y + 18}px`;
}

giftButton.addEventListener('pointermove', (event) => {
  if (event.pointerType === 'mouse') showGiftLabel(event.clientX, event.clientY);
});
giftButton.addEventListener('pointerleave', () => {
  giftLabel.hidden = true;
});
giftButton.addEventListener('focus', () => {
  if (!giftButton.matches(':focus-visible')) return;
  const box = giftButton.getBoundingClientRect();
  showGiftLabel(box.left - 14, box.bottom - 10);
});
giftButton.addEventListener('blur', () => {
  giftLabel.hidden = true;
});

// ---------------------------------------------------------------------------
// People: a name tag for each person in the "To:" bar, with a dot in their
// color. Clicking anywhere on a tag opens it for editing: the name becomes a
// text box (suggesting saved names) and the dot a color picker, with a button
// to remove the person. Enter, or clicking away, finishes; Escape undoes the
// changes. "+" adds a new tag, starting black.
// - A saved person's name uses their saved spelling, and their saved color
//   unless a color has been picked for the tag.
// - A name already tagged isn't added twice; an empty name removes the tag.

const tagList = document.getElementById('name-tags');
const addNameButton = document.getElementById('add-name');
const savedPeopleList = document.getElementById('saved-people');

let savedNames = [];        // everyone pieces have been saved for, A-Z
let savedColors = new Map(); // lowercase name -> their saved color
const tags = [];            // { id, name, color, colorPicked, text }, in order
const tagElements = new Map();
let nextTagId = 1;
let editingTag = null;
let editStart = null;       // the tag's name and color when editing began

getSavedPersonNames()
  .then((names) => {
    savedNames = names;
    savedPeopleList.replaceChildren(...names.map((name) => new Option(name)));
  })
  .catch(() => {
    // Without saved names, names are simply typed.
  });

getPersonColors()
  .then((colors) => {
    savedColors = colors;
  })
  .catch(() => {
    // Without saved colors, everyone starts black.
  });

// A tag's name box is exactly as wide as what's typed in it, or as "name"
// when it's empty, measured in its own font, so nothing is cut off.
const measureCanvas = document.createElement('canvas').getContext('2d');
function fitNameBox(input) {
  const style = getComputedStyle(input);
  measureCanvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const width = Math.max(
    measureCanvas.measureText(input.value).width,
    measureCanvas.measureText(input.placeholder).width,
  );
  input.style.width = `${Math.ceil(width) + 3}px`; // a little room for the caret
}
document.fonts?.ready.then(() => document.querySelectorAll('.name-tag-input').forEach(fitNameBox));

const savedSpelling = (name) => savedNames.find((saved) => personKey(saved) === personKey(name));
const personKey = (name) => name.toLowerCase();

// Puts a tag's element in place of the one it had, or at the end.
function placeTag(tag, element) {
  const old = tagElements.get(tag);
  if (old) old.replaceWith(element);
  else tagList.append(element);
  tagElements.set(tag, element);
}

// A tag at rest: the name and a dot in the person's color.
function tagChip(tag) {
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.className = 'name-tag';
  chip.setAttribute('aria-label', `${tag.name}: change the name or color`);
  const name = document.createElement('span');
  name.className = 'name-tag-name';
  name.textContent = tag.name;
  const dot = document.createElement('span');
  dot.className = 'name-tag-dot';
  dot.style.setProperty('--dot', tag.color);
  chip.append(name, dot);
  chip.addEventListener('click', () => startEditingTag(tag));
  return chip;
}

// A tag being edited: a text box for the name, a color picker in place of the
// dot, and a button to remove the person.
function tagEditor(tag) {
  const editor = document.createElement('div');
  editor.className = 'name-tag is-editing';

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'name-tag-input';
  input.value = tag.name;
  input.placeholder = 'name';
  input.setAttribute('list', 'saved-people');
  input.setAttribute('aria-label', 'Name');
  input.autocomplete = 'off';
  const fitInput = () => fitNameBox(input);
  requestAnimationFrame(fitInput); // once it's on the page, with its font

  const picker = document.createElement('input');
  picker.type = 'color';
  picker.className = 'name-tag-color';
  picker.value = tag.color;
  picker.setAttribute('aria-label', 'Color');


  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'name-tag-remove';
  remove.setAttribute('aria-label', 'Remove this person');
  remove.textContent = '×';

  const setColor = (color) => {
    tag.color = color;
    picker.value = color;
    renderBubbles();
  };

  // Typing a saved person's name picks up their color, unless one was picked.
  input.addEventListener('input', () => {
    fitInput();
    const key = personKey(input.value.trim());
    if (!tag.colorPicked && savedColors.has(key)) setColor(savedColors.get(key));
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      finishEditingTag();
      addNameButton.focus();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      cancelEditingTag();
    }
  });
  picker.addEventListener('input', () => {
    tag.colorPicked = true;
    setColor(picker.value);
  });
  remove.addEventListener('click', () => {
    removeTag(tag);
    addNameButton.focus();
  });

  // Clicking or tabbing away from the tag finishes editing it.
  editor.addEventListener('focusout', (event) => {
    if (editingTag === tag && !editor.contains(event.relatedTarget)) finishEditingTag();
  });

  editor.append(input, picker, remove);
  return editor;
}

function startEditingTag(tag) {
  if (editingTag === tag) return;
  if (editingTag) finishEditingTag();
  editingTag = tag;
  editStart = { name: tag.name, color: tag.color, colorPicked: tag.colorPicked };
  const editor = tagEditor(tag);
  placeTag(tag, editor);
  const input = editor.querySelector('.name-tag-input');
  input.focus();
  input.select();
}

function finishEditingTag() {
  const tag = editingTag;
  if (!tag) return;
  editingTag = null;

  let name = tagElements.get(tag).querySelector('.name-tag-input').value.trim().replace(/\s+/g, ' ');
  name = savedSpelling(name) || name;
  const alreadyTagged = tags.some((other) => other !== tag && personKey(other.name) === personKey(name));
  if (!name || alreadyTagged) {
    removeTag(tag);
    return;
  }

  if (personKey(name) !== personKey(tag.name) && !tag.colorPicked && savedColors.has(personKey(name))) {
    tag.color = savedColors.get(personKey(name));
  }
  tag.name = name;
  placeTag(tag, tagChip(tag));
  renderBubbles();
}

function cancelEditingTag() {
  const tag = editingTag;
  if (!tag) return;
  editingTag = null;
  if (!editStart.name) {
    removeTag(tag); // a new tag that was never named
    addNameButton.focus();
    return;
  }
  Object.assign(tag, editStart);
  const chip = tagChip(tag);
  placeTag(tag, chip);
  renderBubbles();
  chip.focus();
}

function removeTag(tag) {
  if (editingTag === tag) editingTag = null;
  tags.splice(tags.indexOf(tag), 1);
  tagElements.get(tag)?.remove();
  tagElements.delete(tag);
  renderBubbles();
}

function addPerson() {
  if (editingTag) finishEditingTag();
  const tag = { id: nextTagId++, name: '', color: DEFAULT_COLOR, colorPicked: false, text: '' };
  tags.push(tag);
  startEditingTag(tag);
}

addNameButton.addEventListener('click', addPerson);

// Clicking anywhere else in the "To:" box (its empty space, or "To:") adds a
// new person too, like clicking into a text box. Clicking a tag edits it.
document.querySelector('.to-bar').addEventListener('click', (event) => {
  if (event.target.closest('.name-tag, .add-name')) return;
  addPerson();
});

// ---------------------------------------------------------------------------
// Speech bubbles: one for each named person, the same as on a piece's card
// (their name above, the bubble in their color with its tail, every other one
// set in a little), holding a box to write what the piece means to them. The
// writing is black or white, whichever reads better on the color.

const bubbleList = document.getElementById('description-bubbles');
const bubbleElements = new Map();

function renderBubbles() {
  const named = tags.filter((tag) => tag.name);
  bubbleElements.forEach((element, tag) => {
    if (!named.includes(tag)) bubbleElements.delete(tag);
  });
  bubbleList.replaceChildren(...named.map((tag) => {
    const speech = bubbleElements.get(tag) || makeBubble(tag);
    bubbleElements.set(tag, speech);
    speech.querySelector('.speech-name').textContent = tag.name;
    const bubble = speech.querySelector('.speech-bubble');
    bubble.style.setProperty('--bubble', tag.color);
    bubble.style.setProperty('--bubble-text', readableTextOn(tag.color));
    speech.querySelector('textarea').placeholder = `Why does this piece remind you of ${tag.name}?`;
    return speech;
  }));
}

function makeBubble(tag) {
  const speech = document.createElement('div');
  speech.className = 'speech';
  const name = document.createElement('label');
  name.className = 'speech-name';
  name.htmlFor = `description-${tag.id}`;
  const bubble = document.createElement('div');
  bubble.className = 'speech-bubble';
  const words = document.createElement('textarea');
  words.id = `description-${tag.id}`;
  words.rows = 1;
  words.value = tag.text;
  // The box grows with what's written.
  const fit = () => {
    words.style.height = 'auto';
    words.style.height = `${words.scrollHeight}px`;
  };
  words.addEventListener('input', () => {
    tag.text = words.value;
    fit();
  });
  requestAnimationFrame(fit);
  bubble.append(words);
  speech.append(name, bubble);
  return speech;
}

// ---------------------------------------------------------------------------
// Collected date: month, day and year, each a box that opens a list to pick
// from (full month names, two-digit days, four-digit years). Typing jumps to
// the first match ("se" September, "7" the 7th, "19" the latest 19xx year),
// and Enter, Tab or clicking away picks it; the arrow keys move through the
// list and Escape closes it. Starts on today, and dates after today aren't
// offered (a day that no longer fits the month moves to its last day).

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];
const FIRST_YEAR = 1900;
const pad2 = (number) => String(number).padStart(2, '0');
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => from + index);

function today() {
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
}

const daysInMonth = (year, month) => new Date(year, month, 0).getDate();
const latestMonth = (year) => (year === today().year ? today().month : 12);
function latestDay(year, month) {
  const now = today();
  const last = daysInMonth(year, month);
  return year === now.year && month === now.month ? Math.min(last, now.day) : last;
}

const collected = today();

function keepDateValid() {
  collected.year = Math.min(collected.year, today().year);
  collected.month = Math.min(collected.month, latestMonth(collected.year));
  collected.day = Math.min(collected.day, latestDay(collected.year, collected.month));
}

const datePickers = [
  createDatePicker('month', () => range(1, latestMonth(collected.year))
    .map((month) => ({ value: month, label: MONTHS[month - 1] }))),
  createDatePicker('day', () => range(1, latestDay(collected.year, collected.month))
    .map((day) => ({ value: day, label: pad2(day) }))),
  createDatePicker('year', () => range(FIRST_YEAR, today().year).reverse()
    .map((year) => ({ value: year, label: String(year) }))),
];

function showCollectedDate() {
  datePickers.forEach((picker) => picker.show());
}

function createDatePicker(part, getOptions) {
  const input = document.getElementById(`collected-${part}`);
  const list = document.getElementById(`collected-${part}-list`);
  let options = [];
  let active = -1;

  const labelOf = (value) => (part === 'month' ? MONTHS[value - 1] : part === 'day' ? pad2(value) : String(value));

  function open() {
    options = getOptions();
    list.replaceChildren(...options.map((option, index) => {
      const item = document.createElement('li');
      item.id = `${list.id}-${index}`;
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(option.value === collected[part]));
      item.textContent = option.label;
      // Picking with the mouse keeps the focus in the box.
      item.addEventListener('mousedown', (event) => {
        event.preventDefault();
        pick(index);
      });
      return item;
    }));
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    highlight(options.findIndex((option) => option.value === collected[part]));
  }

  function close() {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    active = -1;
  }

  function highlight(index) {
    active = index;
    [...list.children].forEach((item, itemIndex) => item.classList.toggle('is-active', itemIndex === index));
    if (index < 0) {
      input.removeAttribute('aria-activedescendant');
      return;
    }
    const item = list.children[index];
    input.setAttribute('aria-activedescendant', item.id);
    item.scrollIntoView({ block: 'nearest' });
  }

  // The first option the typed text leads to: a label starting with it, or
  // (for the month and day) the number typed.
  function match(text) {
    const typed = text.trim().toLowerCase();
    if (!typed) return -1;
    const number = Number(typed);
    return options.findIndex((option) => option.label.toLowerCase().startsWith(typed)
      || (part !== 'year' && Number.isInteger(number) && option.value === number));
  }

  function pick(index) {
    collected[part] = options[index].value;
    keepDateValid();
    close();
    showCollectedDate();
  }

  input.addEventListener('focus', () => {
    open();
    input.select(); // typing replaces what's there
  });
  // Clicking the box again (while it still has the focus) reopens the list.
  input.addEventListener('click', () => {
    if (!list.hidden) return;
    open();
    input.select();
  });
  input.addEventListener('input', () => {
    if (list.hidden) open();
    highlight(match(input.value));
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (list.hidden) open();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      highlight(Math.min(Math.max(active + step, 0), options.length - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault(); // picks the option instead of submitting the form
      if (!list.hidden && active >= 0) pick(active);
    } else if (event.key === 'Escape' && !list.hidden) {
      event.preventDefault();
      close();
      showCollectedDate();
    }
  });
  // Leaving the box picks the option typed or moved to; otherwise it keeps
  // what it had.
  input.addEventListener('blur', () => {
    if (list.hidden) return;
    if (active >= 0) pick(active);
    else {
      close();
      showCollectedDate();
    }
  });
  // Dragging the list's scrollbar keeps the box focused, so the list stays open.
  list.addEventListener('mousedown', (event) => event.preventDefault());

  return {
    show() {
      input.value = labelOf(collected[part]);
    },
  };
}

showCollectedDate();

// ---------------------------------------------------------------------------
// Saving: everything must be filled in. The piece is saved with each
// person's words and the people's colors, then the archive opens to show it.

submitForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (editingTag) finishEditingTag(); // a name still being edited counts

  const people = tags.map((tag) => tag.name);
  const descriptions = Object.fromEntries(tags.map((tag) => [tag.name, tag.text.trim()]));
  const title = document.getElementById('piece-title').value.trim();

  // The date is checked again, in case the page stayed open past midnight.
  const before = { ...collected };
  keepDateValid();
  if (collected.year !== before.year || collected.month !== before.month || collected.day !== before.day) {
    showCollectedDate();
    submitStatus.textContent = "The date collected can't be after today, so it was moved to today.";
    return;
  }

  const missing = !photoOriginal ? 'a photo'
    : !title ? 'a title'
    : people.length === 0 ? 'who this piece reminds you of (use "+")'
    : Object.values(descriptions).some((text) => !text) ? 'why it reminds you of each person'
    : '';
  if (missing) {
    submitStatus.textContent = `Please add ${missing} before submitting.`;
    return;
  }

  const piece = {
    title,
    people,
    descriptions,
    image: photoEdited || photoOriginal,
    dateCollected: `${collected.year}-${pad2(collected.month)}-${pad2(collected.day)}`,
    dateAdded: new Date().toISOString(),
  };
  // An edited photo is saved along with the original and its settings, so it
  // can be edited again from the original later.
  if (photoEdited) {
    piece.originalImage = photoOriginal;
    piece.photoEdits = photoEdits;
  }

  const submitButton = submitForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  submitStatus.textContent = 'Saving…';

  try {
    await savePiece(piece, { giftIdea: isGiftIdea() });
    await savePersonColors(Object.fromEntries(tags.map((tag) => [tag.name, tag.color])));
    window.location.href = 'index.html';
  } catch (error) {
    submitStatus.textContent = 'Sorry, this piece could not be saved. Please try again.';
    submitButton.disabled = false;
  }
});
