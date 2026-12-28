// The piece card form, used both to add a piece (the submit page) and to edit
// one (Looking Back's "Edit piece"):
// - the photo and its title on the left;
// - on the right, a name tag for each person it's for, the date it was
//   collected, and a speech bubble for each person to say what it means to
//   them, in their color;
// - a bookmark in the corner that saves it as a gift idea.
//
// createPieceForm({ mode, idPrefix, start, onSubmit, onCancel, onDelete,
// onEditPhoto, onChoosePhoto }) builds the card and returns { element, focus, setStatus,
// setPhoto }.
// - mode "add": an empty card. The photo is chosen with "Choose File" or
//   dragged onto the frame, then can be edited; it is sent with the rest.
//   The card ends with "Submit".
// - mode "edit": the card starts filled in from `start` ({ photoUrl, title,
//   people: [{ name, color, text }], dateCollected: "YYYY-MM-DD", giftIdea }),
//   every field ready to change. "Edit photo" calls onEditPhoto, and "Choose
//   another" (to its right) calls onChoosePhoto(file); each saves the photo
//   itself and returns its new address (or nothing if cancelled or failed).
//   The card ends with "Delete" at the left and "Cancel" and "Save" at the
//   right.
// - onSubmit(values) is called with { title, people, descriptions, colors,
//   dateCollected, giftIdea, photo } once everything is filled in; it saves
//   and returns an error message, or nothing when done.

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];
const FIRST_YEAR = 1900;
const pad2 = (number) => String(number).padStart(2, '0');
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => from + index);
const nameKey = (name) => name.toLowerCase();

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

// The small label that follows the cursor over a card's bookmark (one per page).
function giftCursorLabel() {
  let label = document.getElementById('gift-label');
  if (!label) {
    label = document.createElement('div');
    label.className = 'cursor-label';
    label.id = 'gift-label';
    label.setAttribute('aria-hidden', 'true');
    label.hidden = true;
    label.textContent = 'Save this idea as a gift?';
    document.body.append(label);
  }
  return label;
}

function pieceFormMarkup(p, mode) {
  const datePicker = (part, label, extra) => `
          <div class="date-picker date-picker-${part}">
            <input type="text" id="${p}-collected-${part}" class="date-input" role="combobox" aria-label="${label}"
              aria-expanded="false" aria-controls="${p}-collected-${part}-list" aria-autocomplete="list"
              placeholder="${part[0].toUpperCase()}${part.slice(1)}" autocomplete="off" ${extra}>
            <ul id="${p}-collected-${part}-list" class="date-options" role="listbox" aria-label="${label}" hidden></ul>
          </div>`;
  const adding = mode === 'add';
  return `
    <!-- Saves the piece as a gift idea; pointing at it shows a small label
         by the cursor -->
    <button type="button" class="gift-bookmark" aria-pressed="false" aria-label="Save this idea as a gift?">
      <svg viewBox="0 0 20 26" aria-hidden="true" focusable="false">
        <path d="M1.5 1.5H18.5V24L10 18.5L1.5 24Z"/>
      </svg>
    </button>

    <!-- The photo and its title -->
    <div class="add-card-picture">
      <div class="add-photo">
        <img class="add-photo-image" alt="Your photo of the piece" hidden>
        ${adding ? `<div class="add-photo-empty">
          <button type="button" class="choose-photo">Choose File</button>
          <p class="add-photo-caption">or upload file here</p>
        </div>` : ''}
      </div>
      <input type="file" class="visually-hidden photo-input" accept="image/*" tabindex="-1" aria-hidden="true">
      <!-- Pick another photo, or crop it and change its brightness and saturation -->
      <div class="add-photo-actions" hidden>
        ${adding
          ? '<button type="button" class="change-photo">Choose another</button><button type="button" class="edit-photo">Edit photo</button>'
          : '<button type="button" class="edit-photo">Edit photo</button><button type="button" class="change-photo">Choose another</button>'}
      </div>

      <label class="visually-hidden" for="${p}-title">Title this piece</label>
      <input type="text" id="${p}-title" class="add-title" placeholder="${adding ? 'Title this new piece' : 'Title this piece'}" autocomplete="off">
    </div>

    <!-- Who it's for, when it was collected, and what it means to each person -->
    <div class="add-card-writing">
      <!-- A name tag for each person: click one to change the name or color;
           "+" (or the empty space) adds another -->
      <div class="to-bar" role="group" aria-labelledby="${p}-to-label">
        <span class="to-label" id="${p}-to-label"><span aria-hidden="true">To:</span><span class="visually-hidden">Who in your life are you reminded of?</span></span>
        <div class="name-tags"></div>
        <button type="button" class="add-name" aria-label="Add a person">
          <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M8 3.5V12.5M3.5 8H12.5"/></svg>
        </button>
      </div>
      <datalist id="${p}-saved-people"></datalist>

      <!-- Month, day and year: each opens a list to pick from, and typing
           jumps to the match. Later dates than today aren't offered. -->
      <fieldset class="collected">
        <legend>Collected...</legend>
        <div class="date-pickers">${datePicker('month', 'Month collected', 'spellcheck="false"')}${datePicker('day', 'Day collected', 'inputmode="numeric"')}${datePicker('year', 'Year collected', 'inputmode="numeric"')}
        </div>
      </fieldset>

      <!-- A speech bubble for each person, in their color, to write what the
           piece means to them -->
      <div class="speech-list"></div>

      <div class="add-card-submit">
        ${adding ? '' : '<button type="button" class="card-delete">Delete</button>'}
        <p class="card-status" role="status"></p>
        ${adding ? '<button type="submit">Submit</button>' : '<button type="button" class="card-cancel">Cancel</button><button type="submit">Save</button>'}
      </div>
    </div>`;
}

function createPieceForm({ mode = 'add', idPrefix = 'piece', start = {}, onSubmit, onCancel, onDelete, onEditPhoto, onChoosePhoto }) {
  const form = document.createElement('form');
  form.className = `add-card piece-form is-${mode}`;
  form.noValidate = true;
  form.innerHTML = pieceFormMarkup(idPrefix, mode);
  const find = (selector) => form.querySelector(selector);
  const status = find('.card-status');
  const setStatus = (text) => {
    status.textContent = text;
  };

  // -------------------------------------------------------------------------
  // The photo. Adding: "Choose File" inside the frame, or a picture dragged
  // onto it; once chosen, the frame takes the photo's shape, with buttons
  // below to choose another or edit it (the edited photo is what's saved,
  // with the original and its settings). Editing: the piece's photo, with
  // "Edit photo" and "Choose another" below, each saving the photo right away.

  const photoFrame = find('.add-photo');
  const photoImage = find('.add-photo-image');
  const photoActions = find('.add-photo-actions');
  const editPhotoButton = find('.edit-photo');
  const photo = { original: null, edits: null, edited: null };
  let previewUrl = null;

  photoImage.addEventListener('load', () => {
    photoFrame.style.setProperty('--ratio', photoImage.naturalWidth / photoImage.naturalHeight);
    photoFrame.classList.add('has-photo');
    photoImage.hidden = false;
    const empty = find('.add-photo-empty');
    if (empty) empty.hidden = true;
    photoActions.hidden = false;
  });

  function setPhoto(url) {
    photoImage.src = url;
  }

  if (mode === 'add') {
    const input = find('.photo-input');
    const caption = find('.add-photo-caption');
    const CAPTION = 'or upload file here';

    const showPreview = (blob) => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      previewUrl = URL.createObjectURL(blob);
      setPhoto(previewUrl);
    };
    // A newly chosen photo starts with no edits; cancelling the file chooser
    // keeps the photo already chosen.
    const usePhoto = (file) => {
      if (!file) return;
      Object.assign(photo, { original: file, edits: null, edited: null });
      caption.textContent = CAPTION;
      showPreview(file);
    };

    find('.choose-photo').addEventListener('click', () => input.click());
    find('.change-photo').addEventListener('click', () => input.click());
    // Clicking anywhere in the empty frame chooses a file too.
    photoFrame.addEventListener('click', (event) => {
      if (!photo.original && !event.target.closest('button')) input.click();
    });
    input.addEventListener('change', () => usePhoto(input.files[0]));
    photoImage.addEventListener('error', () => {
      photo.original = null;
      caption.textContent = "that picture couldn't be opened: please choose another";
    });

    editPhotoButton.addEventListener('click', async () => {
      if (!photo.original) return;
      const result = await openPhotoEditor(photo.original, photo.edits || NO_PHOTO_EDITS);
      editPhotoButton.focus();
      if (!result) return; // cancelled
      photo.edits = result.edits;
      photo.edited = result.image;
      showPreview(photo.edited || photo.original);
    });

    // Dragging a picture onto the frame chooses it. The frame is highlighted
    // while a file is held over it.
    const carriesFiles = (event) => [...event.dataTransfer.types].includes('Files');
    photoFrame.addEventListener('dragover', (event) => {
      if (!carriesFiles(event)) return;
      event.preventDefault(); // allows the drop
      event.dataTransfer.dropEffect = 'copy';
      photoFrame.classList.add('is-drag-over');
    });
    photoFrame.addEventListener('dragleave', (event) => {
      if (!photoFrame.contains(event.relatedTarget)) photoFrame.classList.remove('is-drag-over');
    });
    photoFrame.addEventListener('drop', (event) => {
      event.preventDefault();
      photoFrame.classList.remove('is-drag-over');
      const file = [...event.dataTransfer.files].find((item) => item.type.startsWith('image/'));
      if (!file) {
        caption.textContent = "that isn't an image: please drop a picture";
        return;
      }
      usePhoto(file);
    });
    // A file dropped anywhere else on the page would make the browser open
    // it, leaving the form and losing what was typed, so it is ignored.
    ['dragover', 'drop'].forEach((type) => {
      window.addEventListener(type, (event) => {
        if (!carriesFiles(event) || photoFrame.contains(event.target)) return;
        event.preventDefault();
        if (type === 'dragover') event.dataTransfer.dropEffect = 'none';
      });
    });
  } else {
    if (start.photoUrl) setPhoto(start.photoUrl);
    editPhotoButton.addEventListener('click', async () => {
      const url = onEditPhoto && await onEditPhoto();
      editPhotoButton.focus();
      if (url) setPhoto(url);
    });
    // "Choose another" replaces the photo; cancelling the file chooser keeps it.
    const input = find('.photo-input');
    const chooseButton = find('.change-photo');
    chooseButton.addEventListener('click', () => input.click());
    input.addEventListener('change', async () => {
      const file = input.files[0];
      input.value = ''; // so choosing the same file again still counts
      if (!file) return;
      if (!file.type.startsWith('image/')) {
        setStatus("That isn't an image: please choose a picture.");
        return;
      }
      const url = onChoosePhoto && await onChoosePhoto(file);
      chooseButton.focus();
      if (url) setPhoto(url);
    });
  }

  // -------------------------------------------------------------------------
  // Gift idea: the bookmark in the corner. Clicking it fills it in (saved as a
  // gift idea) or empties it. Pointing at it shows a small label beside the
  // cursor; focusing it with the keyboard shows the label under it.

  const giftButton = find('.gift-bookmark');
  const giftLabel = giftCursorLabel();
  const isGiftIdea = () => giftButton.getAttribute('aria-pressed') === 'true';
  giftButton.setAttribute('aria-pressed', String(Boolean(start.giftIdea)));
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

  // -------------------------------------------------------------------------
  // People: a name tag for each person in the "To:" bar, with a dot in their
  // color. Clicking anywhere on a tag opens it for editing: the name becomes a
  // text box (suggesting saved names) and the dot a color picker, with a
  // button to remove the person. Enter, or clicking away, finishes; Escape
  // undoes the changes. "+" (or the bar's empty space) adds a new tag,
  // starting black.
  // - A saved person's name uses their saved spelling, and their saved color
  //   unless a color has been picked for the tag.
  // - A name already tagged isn't added twice; an empty name removes the tag.

  const tagList = find('.name-tags');
  const addNameButton = find('.add-name');
  const savedPeopleList = find('datalist');

  let savedNames = [];          // everyone pieces have been saved for, A-Z
  let savedColors = new Map();  // lowercase name -> their saved color
  const tags = [];              // { id, name, color, colorPicked, text }, in order
  const tagElements = new Map();
  let nextTagId = 1;
  let editingTag = null;
  let editStart = null;         // the tag's name and color when editing began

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
      // Without saved colors, new people start black.
    });

  const savedSpelling = (name) => savedNames.find((saved) => nameKey(saved) === nameKey(name));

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

  // A tag being edited: a text box for the name, a color picker in place of
  // the dot, and a button to remove the person.
  function tagEditor(tag) {
    const editor = document.createElement('div');
    editor.className = 'name-tag is-editing';

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'name-tag-input';
    input.value = tag.name;
    input.placeholder = 'name';
    input.setAttribute('list', savedPeopleList.id);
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
      const key = nameKey(input.value.trim());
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
    const alreadyTagged = tags.some((other) => other !== tag && nameKey(other.name) === nameKey(name));
    if (!name || alreadyTagged) {
      removeTag(tag);
      return;
    }

    if (nameKey(name) !== nameKey(tag.name) && !tag.colorPicked && savedColors.has(nameKey(name))) {
      tag.color = savedColors.get(nameKey(name));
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
  // Clicking anywhere else in the "To:" box (its empty space, or "To:") adds
  // a new person too, like clicking into a text box. Clicking a tag edits it.
  find('.to-bar').addEventListener('click', (event) => {
    if (event.target.closest('.name-tag, .add-name')) return;
    addPerson();
  });

  // -------------------------------------------------------------------------
  // What it means to each person: a gray bar for each named person (their
  // name above), like a message box, to write what the piece means to them.
  // Once something is written, a round button with an upward arrow appears at
  // its end, in the person's color with a black or white arrow (whichever
  // reads better on the color). The arrow keeps the words: the bar becomes a
  // speech bubble in the person's color, as on a finished piece's card, and
  // the next person still to write for is up next. Clicking the bubble turns
  // it back into the bar (with its arrow) to change the words. Nothing is
  // added to the archive until "Submit" (or "Save").

  const bubbleList = find('.speech-list');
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
      const send = speech.querySelector('.description-send');
      send.style.setProperty('--send', tag.color);
      send.style.setProperty('--send-arrow', readableTextOn(tag.color));
      send.setAttribute('aria-label', `Keep what this means to ${tag.name}`);
      const bubble = speech.querySelector('.speech-bubble');
      bubble.style.setProperty('--bubble', tag.color);
      bubble.style.setProperty('--bubble-text', readableTextOn(tag.color));
      bubble.setAttribute('aria-label', `What this means to ${tag.name}: ${tag.text.trim()}. Click to change it.`);
      speech.querySelector('textarea').placeholder = `Why does this piece remind you of ${tag.name}?`;
      return speech;
    }));
  }

  function makeBubble(tag) {
    const speech = document.createElement('div');
    speech.className = 'speech';
    const name = document.createElement('label');
    name.className = 'speech-name';
    name.htmlFor = `${idPrefix}-description-${tag.id}`;
    const bar = document.createElement('div');
    bar.className = 'description-bar';
    const words = document.createElement('textarea');
    words.id = `${idPrefix}-description-${tag.id}`;
    words.rows = 1;
    words.value = tag.text;
    // The box grows with what's written.
    const fit = () => {
      words.style.height = 'auto';
      words.style.height = `${words.scrollHeight}px`;
    };
    const send = document.createElement('button');
    send.type = 'button';
    send.className = 'description-send';
    send.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M8 13V3.5M3.75 7.5L8 3.25L12.25 7.5"/></svg>';
    const showSend = () => {
      send.hidden = !words.value.trim();
    };

    // The kept words, as a speech bubble; clicking it goes back to writing.
    const bubble = document.createElement('button');
    bubble.type = 'button';
    bubble.className = 'speech-bubble description-kept';
    bubble.title = 'Click to change';

    function keep(isKept) {
      bar.hidden = isKept;
      bubble.hidden = !isKept;
      if (isKept) {
        bubble.textContent = words.value.trim();
        bubble.setAttribute('aria-label', `What this means to ${tag.name}: ${bubble.textContent}. Click to change it.`);
      }
    }

    words.addEventListener('input', () => {
      tag.text = words.value;
      fit();
      showSend();
    });
    send.addEventListener('click', () => {
      tag.text = words.value;
      keep(true);
      const next = tags.find((other) => other.name && !other.text.trim());
      const nextBox = next && bubbleElements.get(next)?.querySelector('textarea');
      if (nextBox) nextBox.focus();
      else bubble.focus({ focusVisible: false });
    });
    bubble.addEventListener('click', () => {
      keep(false);
      showSend();
      fit();
      words.focus();
      words.setSelectionRange(words.value.length, words.value.length);
    });

    showSend();
    // Words already there when editing a piece show as kept.
    keep(Boolean(tag.text.trim()));
    requestAnimationFrame(fit);
    bar.append(words, send);
    speech.append(name, bar, bubble);
    return speech;
  }

  // -------------------------------------------------------------------------
  // Collected date: month, day and year, each a box that opens a list to pick
  // from (full month names, two-digit days, four-digit years). Typing jumps to
  // the first match ("se" September, "7" the 7th, "19" the latest 19xx year),
  // and Enter, Tab or clicking away picks it; the arrow keys move through the
  // list and Escape closes it. Dates after today aren't offered (a day that no
  // longer fits the month moves to its last day).

  const collected = today();
  if (start.dateCollected) {
    const [year, month, day] = start.dateCollected.split('-').map(Number);
    Object.assign(collected, { year, month, day });
  }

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
    const input = find(`#${idPrefix}-collected-${part}`);
    const list = find(`#${idPrefix}-collected-${part}-list`);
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

  // -------------------------------------------------------------------------
  // Filling in: the title, the people with their colors and words, the date.

  find('.add-title').value = start.title || '';
  (start.people || []).forEach(({ name, color, text }) => {
    const tag = { id: nextTagId++, name, color: color || DEFAULT_COLOR, colorPicked: false, text: text || '' };
    tags.push(tag);
    placeTag(tag, tagChip(tag));
  });
  renderBubbles();
  showCollectedDate();

  // -------------------------------------------------------------------------
  // Saving: everything must be filled in. Cancel and Delete (editing) hand
  // over to the page.

  if (mode === 'edit') {
    find('.card-cancel').addEventListener('click', () => onCancel && onCancel());
    find('.card-delete').addEventListener('click', () => onDelete && onDelete());
    // Escape (not used by a name tag, list or picker) cancels editing.
    form.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !event.defaultPrevented && onCancel) onCancel();
    });
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (editingTag) finishEditingTag(); // a name still being edited counts

    const people = tags.map((tag) => tag.name);
    const descriptions = Object.fromEntries(tags.map((tag) => [tag.name, tag.text.trim()]));
    const title = find('.add-title').value.trim();

    // The date is checked again, in case the page stayed open past midnight.
    const before = { ...collected };
    keepDateValid();
    if (collected.year !== before.year || collected.month !== before.month || collected.day !== before.day) {
      showCollectedDate();
      setStatus("The date collected can't be after today, so it was moved to today.");
      return;
    }

    const missing = mode === 'add' && !photo.original ? 'a photo'
      : !title ? 'a title'
      : people.length === 0 ? 'who this piece reminds you of (use "+")'
      : Object.values(descriptions).some((text) => !text) ? 'why it reminds you of each person'
      : '';
    if (missing) {
      setStatus(`Please add ${missing} before ${mode === 'add' ? 'submitting' : 'saving'}.`);
      return;
    }

    const submitButton = find('button[type="submit"]');
    submitButton.disabled = true;
    setStatus('Saving…');
    const problem = await onSubmit({
      title,
      people,
      descriptions,
      colors: Object.fromEntries(tags.map((tag) => [tag.name, tag.color])),
      dateCollected: `${collected.year}-${pad2(collected.month)}-${pad2(collected.day)}`,
      giftIdea: isGiftIdea(),
      photo: { ...photo },
    });
    submitButton.disabled = false;
    setStatus(problem || '');
  });

  return {
    element: form,
    setStatus,
    setPhoto,
    focus() {
      find('.add-title').focus();
    },
  };
}
