const db = require('../database');

// Move a guest (session) cart into a member's cart after login / register.
function mergeGuestCart(sessionId, userId) {
  if (!sessionId) return;
  db.transaction(() => {
    const guestItems = db.prepare(
      `SELECT c.id, c.product_id, c.quantity, p.stock
       FROM cart_items c JOIN products p ON p.id = c.product_id
       WHERE c.session_id = ? AND c.user_id IS NULL`
    ).all(sessionId);

    for (const item of guestItems) {
      const owned = db.prepare('SELECT id, quantity FROM cart_items WHERE user_id = ? AND product_id = ?')
        .get(userId, item.product_id);
      const wanted = item.quantity + (owned ? owned.quantity : 0);
      // Cap at stock; a sold-out item keeps its quantity so checkout can report it.
      const quantity = item.stock > 0 ? Math.min(wanted, item.stock) : wanted;
      if (owned) {
        db.prepare('UPDATE cart_items SET quantity = ? WHERE id = ?').run(quantity, owned.id);
        db.prepare('DELETE FROM cart_items WHERE id = ?').run(item.id);
      } else {
        db.prepare('UPDATE cart_items SET user_id = ?, session_id = NULL, quantity = ? WHERE id = ?')
          .run(userId, quantity, item.id);
      }
    }
  })();
}

module.exports = { mergeGuestCart };
