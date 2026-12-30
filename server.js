const app = require('./app');
const { expirePendingOrders } = require('./src/services/orderExpiry');

const PORT = process.env.PORT || 3001;

if (require.main === module) {
  if (!process.env.JWT_SECRET) {
    console.error('Fatal: JWT_SECRET is not set');
    process.exit(1);
  }
  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
    // Only in the real server process, so tests control when the sweep runs.
    const sweep = () => expirePendingOrders().catch((err) => console.error('Order expiry failed:', err.message));
    sweep();
    setInterval(sweep, 5 * 60 * 1000).unref();
  });
}

module.exports = app;
