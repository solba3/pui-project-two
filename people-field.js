// Shared helpers for people's names and colors, used by both pages: names
// joined into a phrase, a row of dots in people's colors, the default color,
// and how well a color reads against white or as a background.

// Joins names into a phrase: "Mom", "Mom and Grandpa", "Mom, Grandpa, and Zoe".
function formatNames(names) {
  return new Intl.ListFormat(undefined, { style: 'long', type: 'conjunction' }).format(names);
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

// ---- Contrast ----
// How much a "#rrggbb" color stands out against white, from 1 (none) to 21.
function contrastOnWhite(hex) {
  const channel = (start) => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  return 1.05 / (luminance + 0.05);
}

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
