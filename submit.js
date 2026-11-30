// The submit page: the "add a piece" card (made by piece-form.js). Submitting
// saves the piece with each person's words and the people's colors, then
// opens the archive to show it.

const addPieceForm = createPieceForm({
  mode: 'add',
  idPrefix: 'piece',
  async onSubmit({ title, people, descriptions, colors, dateCollected, giftIdea, photo }) {
    const piece = {
      title,
      people,
      descriptions,
      image: photo.edited || photo.original,
      dateCollected,
      dateAdded: new Date().toISOString(),
    };
    // An edited photo is saved along with the original and its settings, so
    // it can be edited again from the original later.
    if (photo.edited) {
      piece.originalImage = photo.original;
      piece.photoEdits = photo.edits;
    }
    try {
      await savePiece(piece, { giftIdea });
      await savePersonColors(colors);
      window.location.href = 'index.html';
      return 'Saved.';
    } catch (error) {
      return 'Sorry, this piece could not be saved. Please try again.';
    }
  },
});

document.getElementById('add-piece-card').replaceWith(addPieceForm.element);
