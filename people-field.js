// A field for tagging one or more people, used on the submission form and
// when editing a piece in the archive.
//
// - Each chosen person shows as a tag with a button to remove it.
// - Typing previews, in grey, the first saved name (A-Z) starting with what
//   has been typed; Tab fills it in.
// - Enter or a comma adds the typed name as a tag; Backspace in an empty box
//   removes the last tag.
// - The ▾ button lists saved names to tick on and off, plus "Add a new person".
// - A name matching a saved one apart from capitals uses the saved spelling,
//   so the same person is always sorted and shown the same way.
// - A color picker beside the box chooses the color for the name being typed
//   (black to start). Typing an existing name selects that person's color,
//   which can still be changed. Each tag has a small swatch to recolor them.

// Joins names into a phrase: "Mom", "Mom and Grandpa", "Mom, Grandpa, and Zoe".
function formatNames(names) {
  return new Intl.ListFormat(undefined, { style: 'long', type: 'conjunction' }).format(names);
}

// The same phrase as page content, with each name in its person's color.
// colors is a Map of lowercase name -> color; names without one keep the text color.
// The whole list is wrapped in .people-names, so the joining words ("and",
// commas) share the names' font.
function namesWithColors(names, colors) {
  const parts = new Intl.ListFormat(undefined, { style: 'long', type: 'conjunction' }).formatToParts(names);
  const list = document.createElement('span');
  list.className = 'people-names';
  parts.forEach((part) => {
    if (part.type === 'element') {
      list.append(coloredName(part.value, colors));
    } else {
      list.append(part.value);
    }
  });
  return list;
}

// One name in its person's color.
function coloredName(name, colors) {
  const span = document.createElement('span');
  span.className = 'person-name';
  span.textContent = name;
  const color = colors.get(name.toLowerCase());
  if (color) span.style.color = color;
  return span;
}

// A row of small circles, one in each person's color, to follow a piece's
// title. People without a saved color get a circle in the text color.
// Hovering a circle shows whose it is; screen readers skip the row, since the
// names are given beside it.
function peopleDots(names, colors) {
  const row = document.createElement('span');
  row.className = 'people-dots';
  row.setAttribute('aria-hidden', 'true');
  names.forEach((name) => {
    const dot = document.createElement('span');
    dot.className = 'person-dot';
    dot.title = name;
    const color = colors.get(name.toLowerCase());
    if (color) dot.style.color = color;
    row.append(dot);
  });
  return row;
}

const DEFAULT_COLOR = '#000000';

// ---- Contrast against the white page ----
// WCAG's lowest level with a rule for text contrast is AA, which asks for at
// least 4.5:1 for normal-size text (Level A itself has no contrast rule).
const MIN_CONTRAST = 4.5;

// How much a "#rrggbb" color stands out against white, from 1 (none) to 21.
function contrastOnWhite(hex) {
  const channel = (start) => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  return 1.05 / (luminance + 0.05);
}

const isLowContrast = (color) => contrastOnWhite(color) < MIN_CONTRAST;

// Black or white, whichever is easier to read on a color: the one with the
// higher WCAG contrast ratio against it. contrastOnWhite gives the ratio with
// white, (1 + 0.05) / (L + 0.05); with black it is (L + 0.05) / 0.05, which
// is 21 divided by the ratio with white. (Used for the speech bubbles, the
// album books and the name tags.)
function readableTextOn(color) {
  const withWhite = contrastOnWhite(color);
  const withBlack = 21 / withWhite;
  return withBlack >= withWhite ? '#000000' : '#ffffff';
}

// A "!" shown beside a color that is hard to read on white.
function makeContrastAlert() {
  const alert = document.createElement('span');
  alert.className = 'contrast-alert';
  alert.setAttribute('role', 'img');
  alert.textContent = '!';
  alert.hidden = true;
  return alert;
}

function updateContrastAlert(alert, color) {
  const ratio = contrastOnWhite(color);
  alert.hidden = ratio >= MIN_CONTRAST;
  // Rounded down, so a color just under the line never reads as meeting it.
  const shown = (Math.floor(ratio * 100) / 100).toFixed(2);
  const message = `Low contrast: this color is hard to read on white (${shown}:1; WCAG AA needs at least ${MIN_CONTRAST}:1)`;
  alert.setAttribute('aria-label', message);
  alert.title = message;
}

function createPeopleField(root, { inputId, onChange = () => {} }) {
  const listId = `${inputId}-options`;
  root.classList.add('people-field');
  root.innerHTML = `
    <ul class="people-tags" aria-label="Chosen people"></ul>
    <div class="name-row">
      <div class="name-field">
        <span class="name-preview" aria-hidden="true"><span class="name-preview-typed"></span><span class="name-preview-rest"></span></span>
        <input type="text" id="${inputId}" autocomplete="off" role="combobox"
          aria-autocomplete="both" aria-expanded="false" aria-controls="${listId}">
        <button type="button" class="name-toggle" aria-label="Choose saved names"
          aria-expanded="false" aria-controls="${listId}" tabindex="-1" hidden>&#9662;</button>
        <ul id="${listId}" class="name-options" role="listbox" aria-multiselectable="true"
          aria-label="Saved names" hidden></ul>
      </div>
      <input type="color" class="name-color" value="${DEFAULT_COLOR}"
        aria-label="Color for this person" title="Choose a color for this person">
    </div>`;

  // The "!" beside the picker when its color is hard to read on white.
  const pickerAlert = makeContrastAlert();
  root.querySelector('.name-row').append(pickerAlert);

  const tagList = root.querySelector('.people-tags');
  const input = root.querySelector('input');
  const toggle = root.querySelector('.name-toggle');
  const optionList = root.querySelector('.name-options');
  const previewTyped = root.querySelector('.name-preview-typed');
  const previewRest = root.querySelector('.name-preview-rest');
  const picker = root.querySelector('.name-color');

  let savedNames = [];    // A-Z
  let chosen = [];        // names tagged so far
  let suggestedName = ''; // the saved name being previewed, if any
  let activeOption = -1;  // the option highlighted with the arrow keys

  let savedColors = new Map(); // lowercase name -> color saved in the archive
  let chosenColors = new Map(); // lowercase name -> color picked on this form
  let draftColor = DEFAULT_COLOR; // color picked for a new name still being typed

  const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();
  const isChosen = (name) => chosen.some((other) => sameName(other, name));

  // ---- Colors ----

  // The color for a known person: picked here, or else saved in the archive.
  function knownColor(name) {
    const key = name.toLowerCase();
    return chosenColors.get(key) || savedColors.get(key);
  }

  const colorFor = (name) => knownColor(name) || DEFAULT_COLOR;

  // The picker shows the color for the name being typed: an existing person's
  // color, or the one picked for a new name.
  function syncPicker() {
    const typed = input.value.trim();
    picker.value = (typed && knownColor(typed)) || draftColor;
    updatePickerAlert();
  }

  function updatePickerAlert() {
    const typed = input.value.trim();
    const warning = isLowContrast(picker.value) ? ' (low contrast on white)' : '';
    picker.setAttribute('aria-label', `Color for ${typed || 'this person'}${warning}`);
    updateContrastAlert(pickerAlert, picker.value);
  }

  picker.addEventListener('input', () => {
    const typed = input.value.trim();
    if (typed && knownColor(typed)) {
      chosenColors.set(typed.toLowerCase(), picker.value); // recolor an existing person
    } else {
      draftColor = picker.value; // for the new name being typed
    }
    updatePickerAlert();
    renderTags();
    renderOptions();
  });

  // ---- Tags ----

  function renderTags() {
    tagList.replaceChildren(...chosen.map((name, index) => {
      const tag = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = name;
      label.style.color = colorFor(name);

      // A small swatch to recolor this person.
      const swatch = document.createElement('input');
      swatch.type = 'color';
      swatch.className = 'tag-color';
      swatch.value = colorFor(name);
      swatch.setAttribute('aria-label', `Color for ${name}`);
      swatch.title = `Color for ${name}`;
      const alert = makeContrastAlert();
      updateContrastAlert(alert, swatch.value);

      swatch.addEventListener('input', () => {
        chosenColors.set(name.toLowerCase(), swatch.value);
        label.style.color = swatch.value;
        updateContrastAlert(alert, swatch.value);
        renderOptions();
        syncPicker();
      });

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '×';
      remove.setAttribute('aria-label', `Remove ${name}`);
      remove.addEventListener('click', () => {
        chosen.splice(index, 1);
        changed();
        input.focus();
      });

      tag.append(swatch, label, alert, remove);
      return tag;
    }));
    tagList.hidden = chosen.length === 0;
  }

  function changed() {
    renderTags();
    renderOptions();
    onChange();
  }

  function addName(rawName) {
    const typed = rawName.trim();
    if (!typed) return;
    const name = savedNames.find((saved) => sameName(saved, typed)) || typed;
    if (!isChosen(name)) chosen.push(name);

    // A new person takes the color picked for them; the picker then starts
    // over at black for the next name.
    if (!knownColor(name)) chosenColors.set(name.toLowerCase(), draftColor);
    draftColor = DEFAULT_COLOR;

    input.value = '';
    updatePreview();
    syncPicker();
    changed();
  }

  // ---- Fill-in preview ----

  // Shows the rest of the first matching saved name after what has been typed.
  // The typed part is drawn invisibly so the rest lines up after it.
  function updatePreview() {
    const typed = input.value;
    const caretAtEnd = input.selectionStart === typed.length && input.selectionEnd === typed.length;
    const match = typed && caretAtEnd && document.activeElement === input
      ? savedNames.find((name) => !isChosen(name) && name.toLowerCase().startsWith(typed.toLowerCase()))
      : undefined;

    suggestedName = match && match.length > typed.length ? match : '';
    previewTyped.textContent = suggestedName ? typed : '';
    previewRest.textContent = suggestedName ? suggestedName.slice(typed.length) : '';
  }

  // ---- Dropdown of saved names ----

  function renderOptions() {
    const options = savedNames.map((name, index) => {
      const option = document.createElement('li');
      option.id = `${listId}-${index}`;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', String(isChosen(name)));
      option.dataset.name = name;
      option.textContent = name;
      if (knownColor(name)) option.style.color = knownColor(name);
      return option;
    });

    const addNew = document.createElement('li');
    addNew.id = `${listId}-new`;
    addNew.setAttribute('role', 'option');
    addNew.setAttribute('aria-selected', 'false');
    addNew.className = 'name-option-new';
    addNew.textContent = '+ Add a new person';

    optionList.replaceChildren(...options, addNew);
    if (activeOption >= 0) setActiveOption(activeOption);
  }

  function setActiveOption(index) {
    const options = optionList.children;
    activeOption = Math.max(0, Math.min(index, options.length - 1));
    [...options].forEach((option, i) => option.classList.toggle('is-active', i === activeOption));
    input.setAttribute('aria-activedescendant', options[activeOption].id);
    options[activeOption].scrollIntoView({ block: 'nearest' });
  }

  function openOptions() {
    optionList.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    toggle.setAttribute('aria-expanded', 'true');
  }

  function closeOptions() {
    optionList.hidden = true;
    activeOption = -1;
    input.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    [...optionList.children].forEach((option) => option.classList.remove('is-active'));
  }

  // Ticks a saved name on or off; the list stays open so several can be picked.
  function chooseOption(option) {
    if (!option.dataset.name) {
      closeOptions();
      input.placeholder = 'Type a name, then press Enter';
      input.focus();
      return;
    }
    const name = option.dataset.name;
    if (isChosen(name)) {
      chosen = chosen.filter((other) => !sameName(other, name));
    } else {
      chosen.push(name);
    }
    changed();
  }

  // ---- Events ----

  input.addEventListener('input', () => {
    closeOptions();
    updatePreview();
    syncPicker();
    onChange();
  });
  input.addEventListener('focus', updatePreview);
  input.addEventListener('blur', () => {
    closeOptions();
    updatePreview();
  });
  // Moving the caret away from the end hides the preview.
  input.addEventListener('keyup', updatePreview);
  input.addEventListener('click', updatePreview);

  input.addEventListener('keydown', (event) => {
    const listOpen = !optionList.hidden;

    if (event.key === 'Tab' && !event.shiftKey && suggestedName) {
      event.preventDefault();
      input.value = suggestedName;
      updatePreview();
      syncPicker();
      onChange();
    } else if (event.key === 'ArrowDown' && savedNames.length) {
      event.preventDefault();
      if (!listOpen) openOptions();
      setActiveOption(listOpen ? activeOption + 1 : 0);
    } else if (event.key === 'ArrowUp' && listOpen) {
      event.preventDefault();
      setActiveOption(activeOption - 1);
    } else if (event.key === 'Enter' && listOpen && activeOption >= 0) {
      event.preventDefault(); // tick the name instead of submitting the form
      chooseOption(optionList.children[activeOption]);
    } else if ((event.key === 'Enter' || event.key === ',') && input.value.trim()) {
      event.preventDefault(); // add the name instead of submitting the form
      addName(input.value);
    } else if (event.key === 'Backspace' && !input.value && chosen.length) {
      chosen.pop();
      changed();
    } else if (event.key === 'Escape' && listOpen) {
      event.stopPropagation(); // close just the list, not anything around it
      closeOptions();
    }
  });

  // Pressing on the button or a name would normally take focus from the box
  // (closing the list); keeping focus lets the click go through.
  toggle.addEventListener('mousedown', (event) => event.preventDefault());
  optionList.addEventListener('mousedown', (event) => event.preventDefault());

  toggle.addEventListener('click', () => {
    if (optionList.hidden) {
      openOptions();
    } else {
      closeOptions();
    }
    input.focus();
  });

  optionList.addEventListener('click', (event) => {
    const option = event.target.closest('[role="option"]');
    if (option) chooseOption(option);
  });

  renderTags();

  return {
    // The tagged names; with includeTyped, also a name still being typed.
    getNames({ includeTyped = false } = {}) {
      const typed = input.value.trim();
      return includeTyped && typed && !isChosen(typed) ? [...chosen, typed] : [...chosen];
    },

    // A name still being typed, not yet a tag.
    getTypedName() {
      return input.value.trim();
    },

    // Turns a name still being typed into a tag (used before saving).
    commitTyped() {
      addName(input.value);
    },

    setNames(names) {
      chosen = [];
      names.forEach((name) => {
        if (!isChosen(name)) chosen.push(name);
      });
      chosenColors = new Map();
      draftColor = DEFAULT_COLOR;
      input.value = '';
      input.placeholder = '';
      closeOptions();
      updatePreview();
      syncPicker();
      changed();
    },

    // Colors already saved for people, as a Map of lowercase name -> color.
    setSavedColors(colors) {
      savedColors = new Map(colors);
      syncPicker();
      renderTags();
      renderOptions();
    },

    // { name: color } for each tagged name, to save with the piece.
    getColors() {
      const colors = {};
      chosen.forEach((name) => {
        colors[name] = colorFor(name);
      });
      return colors;
    },

    // The dropdown only appears once at least one name has been saved.
    setSavedNames(names) {
      savedNames = [...names];
      toggle.hidden = savedNames.length === 0;
      renderOptions();
    },

    focus() {
      input.focus();
    },
  };
}

// ---------------------------------------------------------------------------
// Description boxes: one "Why does this remind you of …?" box for each tagged
// person. Before anyone is tagged there is a single box, named after a name
// still being typed (or "them"); what is written there carries over to the
// first person tagged. Text written for someone stays if they are untagged
// and tagged again.

function createDescriptionFields(root, { idPrefix }) {
  const texts = new Map();   // person (lowercase) -> text written for them
  const entries = new Map(); // person (lowercase) -> { entry, label, box }
  let shown = [];            // [{ key, name }] for the boxes on screen
  let counter = 0;

  const keyFor = (name) => name.toLowerCase();
  const UNTAGGED = ''; // the box shown before anyone is tagged

  function makeEntry(key) {
    counter += 1;
    const entry = document.createElement('div');
    entry.className = 'description-entry';

    const label = document.createElement('label');
    label.htmlFor = `${idPrefix}-${counter}`;

    const box = document.createElement('textarea');
    box.id = label.htmlFor;
    box.rows = 5;
    box.required = true;
    box.value = texts.get(key) || '';
    box.addEventListener('input', () => texts.set(key, box.value));

    entry.append(label, box);
    return { entry, label, box };
  }

  return {
    // Shows a box for each tagged name, or one box when nobody is tagged yet.
    update(names, typedName = '') {
      const wanted = names.length
        ? names.map((name) => ({ key: keyFor(name), name }))
        : [{ key: UNTAGGED, name: typedName.trim() || 'them' }];

      // What was written before anyone was tagged belongs to the first person.
      if (names.length && texts.get(UNTAGGED) && !texts.get(wanted[0].key)) {
        texts.set(wanted[0].key, texts.get(UNTAGGED));
        texts.delete(UNTAGGED);
      }

      // Remove boxes no longer wanted, and add or relabel the rest in order.
      const wantedKeys = new Set(wanted.map((item) => item.key));
      entries.forEach((parts, key) => {
        if (!wantedKeys.has(key)) {
          parts.entry.remove();
          entries.delete(key);
        }
      });

      const sameOrder = shown.length === wanted.length && shown.every((item, i) => item.key === wanted[i].key);
      wanted.forEach(({ key, name }) => {
        if (!entries.has(key)) entries.set(key, makeEntry(key));
        const parts = entries.get(key);
        parts.label.textContent = `Why does this remind you of ${name}?`;
        if (!sameOrder) root.append(parts.entry); // appending moves it into order
      });
      shown = wanted;
    },

    // { name: text } for each tagged name, in order.
    getDescriptions(names) {
      const descriptions = {};
      names.forEach((name) => {
        descriptions[name] = (texts.get(keyFor(name)) || '').trim();
      });
      return descriptions;
    },

    // Starts the boxes off with existing text, given as { name: text }.
    setDescriptions(descriptions) {
      texts.clear();
      entries.forEach((parts) => parts.entry.remove());
      entries.clear();
      shown = [];
      Object.entries(descriptions).forEach(([name, text]) => texts.set(keyFor(name), text));
    },
  };
}
