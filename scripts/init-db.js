const { initializeDatabase, pool } = require('../db');

initializeDatabase()
  .then(async () => {
    await pool.end();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error('Database initialization failed:', err.message);
    try {
      await pool.end();
    } catch (_) {}
    process.exit(1);
  });
