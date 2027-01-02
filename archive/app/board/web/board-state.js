// Keep all objects in insertion order, six slots per page.
export class BoardState {
  constructor({ pageSize = 6 } = {}) {
    this.pageSize = pageSize;
    this.cards = [];
    this.currentPage = 0;
  }

  get pageCount() {
    return Math.max(1, Math.ceil(this.cards.length / this.pageSize));
  }

  goToPage(page) {
    this.currentPage = Math.max(0, Math.min(page, this.pageCount - 1));
  }

  reset() {
    this.cards = [];
    this.currentPage = 0;
  }

  upsert(card) {
    const idx = this.cards.findIndex((item) => item.card_id === card.card_id);
    if (idx >= 0) {
      this.cards[idx] = { ...this.cards[idx], ...card };
    } else {
      this.cards.push(card);
      this.currentPage = Math.floor((this.cards.length - 1) / this.pageSize);
    }
    return this.cards;
  }
}
